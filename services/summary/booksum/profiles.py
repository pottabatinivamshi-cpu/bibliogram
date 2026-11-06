"""Genres, salience profiles, intent multipliers, section templates and writing guides.

GENRES (detected by genre_classifier.py, 14 + fallbacks):
    fiction   : mystery_thriller, psychological_thriller, romance_love, fiction_adventure, horror
    religion  : hindu_epic, christian_western
    history   : islamic_mughal, biography, military_warfare, historical_colonial
    science   : science_academic
    nonfiction: philosophy, self_help
    fallbacks : fiction, nonfiction, general

Each genre has
    GENRE_SALIENCE  which sentence functions matter (decides WHICH sentences are selected)
    GENRE_GUIDES    genre-specific instructions for the writer (decides HOW the summary is written)
    GIST_SECTIONS   the headings of the gist for that genre
    GENRE_TASKS     what the "people" and "about" gist sections must cover
"""
from __future__ import annotations

FUNCTIONS = [
    # narrative functions (fiction)
    "clue", "revelation", "suspect", "conflict", "threat", "relationship", "emotion", "worldbuilding",
    "faction", "power", "location", "history", "politics", "chronology", "turning", "death", "theme",
    # expository functions (nonfiction / history / science)
    "argument", "concept", "definition", "evidence", "example", "recommendation", "conclusion", "limitation",
    "finding", "mechanism", "cause", "consequence", "interpretation", "person_role",
    # genre-specific functions
    "psyche", "faith", "warfare",
]

# =====================================================================================================================
# GENRE -> FAMILY
# =====================================================================================================================
FAMILY_OF = {
    "mystery_thriller": "fiction", "psychological_thriller": "fiction", "romance_love": "fiction",
    "fiction_adventure": "fiction", "horror": "fiction", "fiction": "fiction",
    "hindu_epic": "religion", "christian_western": "religion",
    "islamic_mughal": "history", "biography": "history", "military_warfare": "history",
    "historical_colonial": "history",
    "science_academic": "science",
    "philosophy": "nonfiction", "self_help": "nonfiction", "nonfiction": "nonfiction",
    "general": "general",
}

GENRE_LABELS = {
    "mystery_thriller": "Mystery / Thriller",
    "psychological_thriller": "Psychological thriller",
    "romance_love": "Romance",
    "fiction_adventure": "Fantasy / Adventure",
    "horror": "Horror",
    "hindu_epic": "Hindu epic / mythology",
    "christian_western": "Christian / Western religious",
    "islamic_mughal": "Islamic / Mughal history",
    "biography": "Biography / Memoir",
    "military_warfare": "Military / Warfare",
    "historical_colonial": "Colonial history",
    "science_academic": "Science / Academic",
    "philosophy": "Philosophy",
    "self_help": "Self-help / Personal growth",
    "fiction": "Fiction (general)",
    "nonfiction": "Nonfiction (general)",
    "general": "General",
}

# what users can type with --genre (old names keep working)
GENRE_ALIASES = {
    "mystery": "mystery_thriller", "thriller": "mystery_thriller", "crime": "mystery_thriller",
    "detective": "mystery_thriller",
    "psychological": "psychological_thriller", "psych": "psychological_thriller",
    "romance": "romance_love", "love": "romance_love",
    "fantasy": "fiction_adventure", "adventure": "fiction_adventure", "scifi": "fiction_adventure",
    "sci-fi": "fiction_adventure",
    "ghost": "horror", "supernatural": "horror",
    "hindu": "hindu_epic", "epic": "hindu_epic", "mythology": "hindu_epic", "mahabharata": "hindu_epic",
    "ramayana": "hindu_epic",
    "christian": "christian_western", "bible": "christian_western", "religion": "christian_western",
    "islamic": "islamic_mughal", "mughal": "islamic_mughal",
    "memoir": "biography", "autobiography": "biography",
    "war": "military_warfare", "military": "military_warfare",
    "history": "historical_colonial", "historical": "historical_colonial", "colonial": "historical_colonial",
    "science": "science_academic", "academic": "science_academic", "textbook": "science_academic",
    "philosophical": "philosophy",
    "selfhelp": "self_help", "self-help": "self_help", "business": "self_help",
    "novel": "fiction", "literary": "fiction",
}


def normalize_genre(genre: str | None) -> str | None:
    if not genre:
        return None
    g = genre.strip().lower().replace(" ", "_")
    g = GENRE_ALIASES.get(g, g)
    return g if g in GENRE_SALIENCE else None


def family_of(genre: str) -> str:
    return FAMILY_OF.get(genre, "general")


# =====================================================================================================================
# SALIENCE: which narrative / expository functions matter per genre
# =====================================================================================================================
_FICTION_BASE = dict(cause=0.5, consequence=0.5, turning=0.6, conflict=0.6, relationship=0.5, emotion=0.3, theme=0.3)

GENRE_SALIENCE = {
    # ---------------- fiction ----------------
    "mystery_thriller": {**_FICTION_BASE, **dict(
        clue=1.0, revelation=1.0, suspect=0.9, threat=0.8, death=0.7, turning=0.8, conflict=0.7, chronology=0.5,
        location=0.3, relationship=0.3, emotion=0.2, theme=0.2)},
    "psychological_thriller": {**_FICTION_BASE, **dict(
        psyche=1.0, revelation=0.9, emotion=0.8, relationship=0.8, turning=0.8, suspect=0.6, clue=0.5, death=0.6,
        threat=0.6, cause=0.7, theme=0.5)},
    "romance_love": {**_FICTION_BASE, **dict(
        relationship=1.0, emotion=0.9, conflict=0.6, turning=0.7, revelation=0.4, theme=0.4, location=0.2,
        death=0.3)},
    "fiction_adventure": {**_FICTION_BASE, **dict(
        worldbuilding=1.0, power=0.8, faction=0.7, location=0.6, conflict=0.8, threat=0.6, turning=0.7,
        revelation=0.5, history=0.3, death=0.4)},
    "horror": {**_FICTION_BASE, **dict(
        threat=1.0, death=0.8, emotion=0.8, revelation=0.7, turning=0.6, faith=0.4, location=0.5, conflict=0.5)},
    "fiction": {**_FICTION_BASE, **dict(
        turning=0.9, conflict=0.8, relationship=0.8, emotion=0.6, revelation=0.7, theme=0.6, death=0.5,
        location=0.3, chronology=0.3)},
    # ---------------- religion ----------------
    "hindu_epic": dict(
        faith=0.9, conflict=0.8, turning=0.8, relationship=0.6, theme=0.8, death=0.5, power=0.6, revelation=0.6,
        cause=0.5, consequence=0.6, warfare=0.5, person_role=0.5),
    "christian_western": dict(
        faith=1.0, argument=0.7, theme=0.7, person_role=0.6, history=0.5, conclusion=0.6, interpretation=0.5,
        revelation=0.5, consequence=0.4),
    # ---------------- history ----------------
    "islamic_mughal": dict(
        history=1.0, politics=0.9, chronology=0.9, person_role=0.9, faith=0.6, warfare=0.6, cause=0.7,
        consequence=0.7, interpretation=0.5, conflict=0.5),
    "biography": dict(
        person_role=1.0, chronology=0.9, turning=0.8, relationship=0.6, consequence=0.6, history=0.5,
        interpretation=0.4, emotion=0.3, conclusion=0.4),
    "military_warfare": dict(
        warfare=1.0, chronology=0.9, person_role=0.8, cause=0.7, consequence=0.8, turning=0.8, politics=0.6,
        death=0.5, location=0.5, conflict=0.7),
    "historical_colonial": dict(
        history=1.0, politics=1.0, cause=0.9, consequence=0.9, chronology=0.8, person_role=0.7, conflict=0.6,
        interpretation=0.6, evidence=0.4),
    # ---------------- science ----------------
    "science_academic": dict(
        definition=1.0, concept=0.9, finding=1.0, evidence=0.9, mechanism=0.9, argument=0.7, limitation=0.7,
        cause=0.6, consequence=0.6, conclusion=0.7, example=0.5),
    # ---------------- nonfiction ----------------
    "philosophy": dict(
        argument=1.0, concept=1.0, definition=0.8, conclusion=0.8, interpretation=0.6, example=0.6,
        limitation=0.5, theme=0.5, cause=0.4),
    "self_help": dict(
        argument=1.0, concept=0.9, recommendation=1.0, conclusion=0.9, evidence=0.7, example=0.7, definition=0.6,
        cause=0.6, consequence=0.6, limitation=0.5, finding=0.5, psyche=0.4),
    "nonfiction": dict(
        argument=1.0, concept=0.9, recommendation=0.8, conclusion=0.9, evidence=0.7, example=0.6, definition=0.6,
        cause=0.6, consequence=0.6, limitation=0.5, finding=0.5, theme=0.4),
    "general": {f: 0.5 for f in FUNCTIONS},
}

# =====================================================================================================================
# INTENTS (unchanged behaviour, a few new multipliers)
# =====================================================================================================================
INTENT_PROFILES = {
    "quick_recap": dict(mult=dict(turning=1.5, death=1.3, revelation=1.3, conclusion=1.4, emotion=0.5, location=0.5,
                                  theme=0.5, example=0.5), budget=0.6, char_w=1.0, novelty_w=1.0),
    "plot":        dict(mult=dict(turning=1.4, conflict=1.3, revelation=1.3, death=1.2, cause=1.3, consequence=1.3,
                                  relationship=0.8, emotion=0.6), budget=1.0, char_w=1.0, novelty_w=1.0),
    "character":   dict(mult=dict(relationship=1.5, emotion=1.3, person_role=1.5, psyche=1.3, worldbuilding=0.6,
                                  location=0.5), budget=1.0, char_w=2.0, novelty_w=1.5),
    "clue":        dict(mult=dict(clue=1.6, suspect=1.5, revelation=1.4, emotion=0.4, relationship=0.5, location=0.6,
                                  theme=0.3), budget=1.0, char_w=1.0, novelty_w=1.0),
    "theme":       dict(mult=dict(theme=2.5, argument=1.5, conclusion=1.5, faith=1.4, psyche=1.3, emotion=1.2,
                                  turning=0.8, clue=0.5, location=0.4), budget=1.0, char_w=0.8, novelty_w=0.8),
    "ideas":       dict(mult=dict(argument=1.6, concept=1.5, definition=1.4, finding=1.4, conclusion=1.4,
                                  recommendation=1.3, example=0.8), budget=1.0, char_w=0.6, novelty_w=1.0),
    "study":       dict(mult={}, budget=1.3, char_w=1.2, novelty_w=1.2),
    "analytical":  dict(mult=dict(theme=1.5, turning=1.3, relationship=1.2, revelation=1.2, argument=1.3,
                                  interpretation=1.3, cause=1.3, consequence=1.3), budget=1.2, char_w=1.0,
                        novelty_w=1.0),
    "what_changed": dict(mult=dict(turning=1.3, revelation=1.3, relationship=1.2), budget=1.0, char_w=1.0,
                         novelty_w=2.0),
    "default":     dict(mult={}, budget=1.0, char_w=1.0, novelty_w=1.0),
}

# =====================================================================================================================
# SECTION TEMPLATES (used to group selected sentences into labelled sections)
# =====================================================================================================================
SECTION_TEMPLATES = {
    "mystery_thriller": [("Key clues", ["clue"]), ("Suspects & alibis", ["suspect"]),
                         ("Revelations", ["revelation", "turning"]), ("Danger & conflict", ["threat", "conflict", "death"])],
    "psychological_thriller": [("The mind", ["psyche"]), ("Relationships", ["relationship", "emotion"]),
                               ("Revelations", ["revelation", "turning"]), ("Danger", ["threat", "death"])],
    "romance_love": [("Relationships", ["relationship"]), ("Emotional beats", ["emotion"]), ("Conflicts", ["conflict"]),
                     ("Turning points", ["turning"])],
    "fiction_adventure": [("World & magic", ["worldbuilding", "power"]), ("Factions", ["faction"]),
                          ("Places", ["location"]), ("Conflicts", ["conflict", "threat"])],
    "horror": [("Threats", ["threat", "death"]), ("Fear & tension", ["emotion"]), ("Revelations", ["revelation"]),
               ("Turning points", ["turning"])],
    "fiction": [("Plot", ["turning", "conflict", "revelation", "cause", "consequence"]),
                ("Characters", ["relationship", "emotion"]), ("Themes", ["theme"])],
    "hindu_epic": [("Dharma & teachings", ["faith", "theme"]), ("Conflicts & wars", ["conflict", "warfare"]),
                   ("Key figures", ["person_role", "relationship"]), ("Turning points", ["turning", "consequence"])],
    "christian_western": [("Faith & teaching", ["faith", "argument"]), ("Key figures", ["person_role"]),
                          ("History", ["history"]), ("Conclusions", ["conclusion", "interpretation"])],
    "islamic_mughal": [("Rulers & court", ["person_role", "politics"]), ("Events", ["chronology", "warfare"]),
                       ("Faith & culture", ["faith"]), ("Causes & consequences", ["cause", "consequence"])],
    "biography": [("Life events", ["chronology", "turning"]), ("People", ["person_role", "relationship"]),
                  ("Legacy", ["consequence", "conclusion", "interpretation"])],
    "military_warfare": [("Battles & campaigns", ["warfare", "chronology"]), ("Commanders", ["person_role"]),
                         ("Causes & outcomes", ["cause", "consequence"]), ("Politics", ["politics"])],
    "historical_colonial": [("Context", ["history", "politics"]), ("People", ["person_role"]),
                            ("Events", ["chronology", "turning", "conflict"]),
                            ("Causes & consequences", ["cause", "consequence"]), ("Interpretation", ["interpretation"])],
    "science_academic": [("Definitions & principles", ["definition", "concept"]),
                         ("Claims & evidence", ["finding", "evidence", "argument"]),
                         ("Mechanisms", ["mechanism", "cause"]), ("Limitations", ["limitation"])],
    "philosophy": [("Core argument", ["argument", "conclusion"]), ("Concepts", ["concept", "definition"]),
                   ("Examples", ["example"]), ("Objections & limits", ["limitation", "interpretation"])],
    "self_help": [("Core argument", ["argument", "conclusion"]), ("Key concepts", ["concept", "definition"]),
                  ("Evidence & examples", ["evidence", "example", "finding"]), ("Practical advice", ["recommendation"])],
    "nonfiction": [("Core argument", ["argument", "conclusion"]), ("Key concepts", ["concept", "definition"]),
                   ("Evidence & examples", ["evidence", "example", "finding"]), ("Practical advice", ["recommendation"])],
    "general": [("Key developments", ["turning", "conflict", "revelation", "argument", "conclusion"]),
                ("People", ["relationship", "person_role"])],
}

# =====================================================================================================================
# WRITING GUIDES
# =====================================================================================================================
GOLDEN_RULES = """\
1. Capture the main idea. Every sentence must support the central idea or an important supporting point.
2. Keep only essential information: major events, arguments, key people, motivations and conclusions. Drop minor
   description, repetition and side incidents.
3. Keep a logical flow. In stories keep cause and effect ("because", "so", "as a result"). In nonfiction connect the
   arguments in order.
4. Preserve the author's meaning. Never change a character's intentions or turn an uncertain claim ("may", "suggests")
   into a fact.
5. Use your own words. Paraphrase; keep names, key terms and short quotations only when needed.
6. Explain the important people: who they are, what they want, how they relate and how they change.
7. Be objective. Report the source; give no opinion, praise or criticism.
8. Be concise but complete: a reader who has not read the book must still follow it.
9. Never invent anything. Use ONLY the facts in the SOURCE NOTES. If something is not in the notes, leave it out.
10. Write clear, natural English. No filler, no generic phrases that could describe any book."""

FAMILY_GUIDES = {
    "fiction": """\
This is a work of fiction. Cover, where the notes support it: the main plot and its turning points, what the
characters want and how they change, the conflicts and their consequences, and the tone or themes. Tell events in
story order and show why each one leads to the next.""",
    "religion": """\
This is a religious or mythological text. Present beliefs, teachings and sacred stories as the text presents them
("according to the text", "the epic tells"), never as your own claims. Keep names of deities, figures and concepts
exactly as written.""",
    "history": """\
This is history or biography. Cover, where the notes support it: the historical context, the important people and
their roles, the major events in chronological order, their causes and consequences. Keep documented facts separate
from the author's interpretation ("the author suggests ...").""",
    "science": """\
This is a science / academic text. Cover, where the notes support it: definitions and core principles, the main
claims and the evidence for them, the processes or mechanisms and how parts relate, key findings or formulas, and
the assumptions and limitations. Keep technical terms exact.""",
    "nonfiction": """\
This is nonfiction. Cover, where the notes support it: the central argument or purpose, the key concepts and the
evidence behind them, an example that makes a hard idea clear, any practical recommendations, and the author's
conclusions and stated limitations. Attribute claims to the author ("the author argues ...").""",
    "general": """\
Identify what the text is about, who or what it concerns, why things happen or why the argument holds, how it
develops, and what the outcome or takeaway is.""",
}

GENRE_GUIDES = {
    "mystery_thriller": """\
Mystery / thriller: make the central crime or threat clear first (what happened, to whom). Follow the investigation:
the key clues, the suspects and their motives, the false leads, and the revelations in the order they come. Keep the
tension and the stakes clear. Reveal the solution only if it is in the notes.""",
    "psychological_thriller": """\
Psychological thriller: focus on the minds of the characters: their obsessions, fears, traumas, secrets and what
drives them. Track who is manipulating or deceiving whom and how perceptions change. If the narrator may be
unreliable, report what the narrator claims as their claims. Keep the twists in the order the notes reveal them.""",
    "romance_love": """\
Romance: centre the summary on the main couple: how they meet, what draws them together, what keeps them apart
(misunderstandings, family, circumstance), the key emotional turning points, and how the relationship ends or
stands. Keep secondary characters only where they affect the couple.""",
    "fiction_adventure": """\
Fantasy / adventure: establish the world and its rules briefly (magic, realms, powers) only as far as the plot needs
them. Follow the quest: the goal, the hero and companions, the villain, the obstacles and battles, and the outcome.""",
    "horror": """\
Horror: make clear what the threat is (supernatural or human), how it first appears, how it escalates, who is
affected, and how the characters respond. Convey the atmosphere of dread in neutral words without sensationalising.""",
    "hindu_epic": """\
Hindu epic / mythology: tell the story through its key figures (gods, avatars, heroes, sages) and their
relationships and lineages. Explain the dharma, karma or moral lesson behind key choices as the text frames it.
Keep Sanskrit names and terms exactly as spelled in the notes.""",
    "christian_western": """\
Christian / Western religious text: identify whether it is narrative (events, figures) or teaching (doctrine,
argument) and summarise accordingly. Present doctrine and miracles as the text's account. Note scriptural
references only where the notes give them.""",
    "islamic_mughal": """\
Islamic / Mughal history: give the rulers, courts and dynasties in order of succession, with their key policies,
campaigns, religious and cultural developments, and the causes and consequences of major events. Keep titles and
Persian or Arabic terms (firman, mansabdar, subah) exactly as written.""",
    "biography": """\
Biography / memoir: follow the life in order: origins, formative experiences, turning points, achievements and
failures, key relationships, and legacy. For a memoir, report the author's own perspective as theirs.""",
    "military_warfare": """\
Military history: give the strategic situation first, then the campaigns and battles in order: the forces and
commanders, the key decisions and tactics, the turning points, the outcome and its consequences.""",
    "historical_colonial": """\
Colonial history: give the context (who ruled whom and why), the main actors (colonial powers, local rulers,
resistance), the major events in order, and their political, economic and social consequences. Keep documented
facts separate from interpretation.""",
    "science_academic": """\
Science / academic: lead with the question or problem, then the key definitions and principles, the main claims and
the evidence or experiments behind them, the mechanisms, and the stated limitations. Keep numbers and terms exact.""",
    "philosophy": """\
Philosophy: state the central question and the author's thesis. Reconstruct the argument step by step: premises,
key concepts and distinctions, examples or thought experiments, objections considered, and the conclusion. Attribute
every position to the philosopher who holds it.""",
    "self_help": """\
Self-help: state the core promise or problem the book addresses, the main ideas or principles, the evidence or
stories used to support them, and the concrete steps or habits it recommends. Attribute advice to the author.""",
}

FIVE_QUESTIONS = """\
Before finishing, check the summary answers what the notes allow: WHAT is it about? WHO are the main subjects? WHY do
things happen / why does the argument hold? HOW do events or ideas develop? SO WHAT: what is the outcome or takeaway?
Treat this as a checklist, not a template; do not write the questions out."""

# =====================================================================================================================
# GIST: headings per genre  (key, heading, intent used to select evidence)
# =====================================================================================================================
def _gist(plot, people, about, plot_intent="plot", people_intent="character", about_intent="theme"):
    return [("overview", "Overview", None), ("plot", plot, plot_intent), ("people", people, people_intent),
            ("about", about, about_intent)]


GIST_SECTIONS = {
    # families (fallbacks)
    "fiction": _gist("Plot", "Main characters", "What the story is about"),
    "religion": _gist("The story / teaching", "Key figures", "Teachings and themes"),
    "history": _gist("What happened", "Key people", "Why it matters", about_intent="analytical"),
    "science": _gist("Main claims", "Key concepts", "Findings and limits", "ideas", "ideas", "analytical"),
    "nonfiction": _gist("Core argument", "Key ideas", "Takeaways", "ideas", "ideas", "theme"),
    "general": _gist("Summary", "Key subjects", "What it is about"),
    # genres
    "mystery_thriller": _gist("The case", "Detective, victim and suspects", "What is really going on"),
    "psychological_thriller": _gist("Plot", "The minds at the centre", "Themes and psychology"),
    "romance_love": _gist("The love story", "The couple and the people around them", "What the story is about"),
    "fiction_adventure": _gist("The quest", "Heroes and villains", "World and themes"),
    "horror": _gist("Plot", "Characters", "The horror and what it means"),
    "hindu_epic": _gist("The story", "Key figures", "Dharma and teachings"),
    "christian_western": _gist("Narrative or teaching", "Key figures", "Teachings and themes"),
    "islamic_mughal": _gist("What happened", "Rulers and key figures", "Significance", about_intent="analytical"),
    "biography": _gist("Life story", "Key people", "Legacy", about_intent="analytical"),
    "military_warfare": _gist("The campaign", "Commanders and forces", "Outcome and significance",
                              about_intent="analytical"),
    "historical_colonial": _gist("What happened", "Key people", "Causes and consequences", about_intent="analytical"),
    "science_academic": _gist("Main claims", "Key concepts", "Findings and limits", "ideas", "ideas", "analytical"),
    "philosophy": _gist("Core argument", "Key ideas", "Implications", "ideas", "ideas", "theme"),
    "self_help": _gist("Core argument", "Key ideas", "Takeaways", "ideas", "ideas", "theme"),
}


def gist_sections(genre: str) -> list:
    return GIST_SECTIONS.get(genre) or GIST_SECTIONS.get(family_of(genre)) or GIST_SECTIONS["general"]


# what the "people" and "about" gist sections must cover (genre first, then family)
_PEOPLE_STORY = ("Introduce the main characters, one short paragraph per person, most important first. For each, say "
                 "who they are, what they want, how they relate to the others and how they change. Start each "
                 "paragraph with the person's name.")
_PEOPLE_HISTORY = ("Introduce the key people, one short paragraph per person, most important first: who they were, "
                   "their role, what they did and how they shaped events. Start each paragraph with the person's name.")
_PEOPLE_IDEAS = ("Explain the key ideas of the book, one short paragraph per idea, in plain words. Say what each idea "
                 "means, why the author thinks it matters, and give an example where the notes contain one.")

GENRE_TASKS = {
    "fiction": {"people": _PEOPLE_STORY, "about": (
        "Explain what the story is fundamentally about: the central conflict, what is at stake for the main "
        "characters, and the themes and emotional tone. Describe; do not judge.")},
    "religion": {"people": (
        "Introduce the key figures (deities, prophets, heroes, sages), one short paragraph each: who they are in the "
        "text, their role and their relationships. Start each paragraph with the name."), "about": (
        "Explain the central teachings, moral lessons and themes as the text presents them.")},
    "history": {"people": _PEOPLE_HISTORY, "about": (
        "Explain the causes and consequences of the main events and why they matter, keeping documented facts "
        "separate from the author's interpretation.")},
    "science": {"people": (
        "Explain the key concepts, one short paragraph per concept: the definition or principle, how it works and how "
        "it connects to the main claims. Keep technical terms exact."), "about": (
        "Summarize the main findings, the evidence they rest on, and the assumptions and limitations that are noted.")},
    "nonfiction": {"people": _PEOPLE_IDEAS, "about": (
        "State the author's main conclusions and practical takeaways, and any limitations or caveats the author "
        "admits.")},
    "general": {"people": (
        "Introduce the main people or subjects, one short paragraph each: who or what they are and why they matter. "
        "Start each paragraph with the name."), "about": (
        "Explain what the text is fundamentally about, its central tension or question, and its outcome.")},
    # genre-specific overrides
    "mystery_thriller": {"people": (
        "Introduce the key people of the case: the investigator, the victim and the main suspects, one short "
        "paragraph each: their role, their connection to the crime and any motive the notes mention. Start each "
        "paragraph with the person's name."), "about": (
        "Explain what is really at stake: the central mystery, the main twists revealed in the notes, and the themes "
        "underneath the crime.")},
    "psychological_thriller": {"people": (
        "Introduce the main characters, one short paragraph each, focusing on their state of mind: their fears, "
        "obsessions, secrets and what drives them, and how they relate to each other. Start each paragraph with the "
        "person's name."), "about": (
        "Explain the psychological core of the story: obsession, trauma, guilt, manipulation or identity as the notes "
        "show them, and how they drive the plot.")},
    "romance_love": {"people": (
        "Introduce the couple first, then the people who matter to their relationship, one short paragraph each: who "
        "they are, what they want and how they affect the relationship. Start each paragraph with the name.")},
    "fiction_adventure": {"about": (
        "Explain the world and its rules as far as the story needs them, and the themes of the quest (courage, "
        "power, fate, loyalty) as the notes show them.")},
    "horror": {"about": (
        "Explain the nature of the threat, how fear builds through the story, and what the horror says about the "
        "characters or the world.")},
    "biography": {"about": (
        "Explain the person's legacy: what they achieved or changed, what shaped them, and how the author judges "
        "their life, keeping facts separate from interpretation.")},
    "military_warfare": {"people": (
        "Introduce the key commanders and forces, one short paragraph each: their side, their role and their key "
        "decisions. Start each paragraph with the name."), "about": (
        "Explain how the conflict was decided, its consequences, and why it matters historically.")},
    "philosophy": {"about": (
        "Explain the implications of the argument: what follows if the author is right, the main objections the text "
        "considers, and where the argument leaves the reader.")},
    "self_help": {"about": (
        "State the practical takeaways: the concrete steps, habits or principles the author recommends, and any "
        "limits or caveats the author admits.")},
}


def genre_task(genre: str, key: str) -> str:
    for k in (genre, family_of(genre), "general"):
        if key in GENRE_TASKS.get(k, {}):
            return GENRE_TASKS[k][key]
    return ""