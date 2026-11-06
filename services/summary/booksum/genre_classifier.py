"""Genre detector: weighted keyword scoring + chapter voting + confidence.

How a book is scored
  1. Every genre has keywords with a weight: 3 = only appears in this genre, 2 = specific, 1 = common but relevant.
     A keyword also matches its simple inflections (murder -> murders, murdered, murdering).
  2. Raw score = sum(count x weight). It is divided by the book length (per 10,000 words) so a 300-page book and a
     30-page book are comparable, and by the size of the keyword list so big lists do not win just by being big.
  3. Chapter voting: every chapter (>= 300 words) is scored on its own and votes for its top genre. A genre that
     dominates one long chapter but nothing else cannot win the book.
  4. Title hint: keywords in the title add a small bonus.
  5. final = 0.65 x (share of the whole-book score) + 0.35 x (share of chapter votes) + title bonus
     confidence = final score of the winner; secondary genre = runner-up if it reaches 60% of the winner.
  6. No genre strong enough (fewer than MIN_DENSITY weighted hits per 10k words) -> writing style decides between
     'fiction' and 'nonfiction' (dialogue, he/she narration vs. you/we and citations).
  7. Story check: a book full of dialogue is a story, so genres that are never told as stories (self-help, science,
     philosophy) are heavily discounted, whatever "you can" or "advice" its characters say. Weight-1 keywords
     (mind, dark, heart, love) appear in all fiction, so in a story they do not count as evidence.
  8. Breadth: a genre resting on one or two words ("ghost" in A Christmas Carol) is discounted against one backed by
     many different keywords.
     The reverse also holds: without dialogue, story genres (romance, horror...) are discounted, so "love" and
     "heart" in Walden or Meditations do not make them romances.
  9. A winner with too little evidence, or a story with a close runner-up, stays plain 'fiction' / 'nonfiction' (the
     keyword guess is kept as secondary) rather than taking a wrong specific genre and its wrong section headings.
  `uncertain=True` tells the pipeline to ask the LLM to break the tie (if a model is loaded).
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field

from .profiles import FAMILY_OF, GENRE_LABELS

# ---------------------------------------------------------------------------------------------------------------------
# keyword profiles: (word or phrase, weight)
# ---------------------------------------------------------------------------------------------------------------------
GENRE_KEYWORDS: dict[str, list[tuple[str, int]]] = {
    "islamic_mughal": [
        ("allah", 3), ("mughal", 3), ("jahangir", 3), ("akbar", 3), ("firman", 3), ("mansabdar", 3), ("durbar", 3),
        ("dargah", 3), ("farman", 3), ("jagir", 3), ("subah", 3), ("khutba", 3), ("aurangzeb", 3), ("wazir", 3),
        ("shah jahan", 3), ("babur", 3), ("humayun", 3),
        ("quran", 2), ("mosque", 2), ("sultan", 2), ("caliph", 2), ("jihad", 2), ("ramadan", 2), ("hajj", 2),
        ("sufi", 2), ("dervish", 2), ("mausoleum", 2), ("persian", 2), ("vizier", 2), ("diwan", 2), ("amir", 2),
        ("islam", 1), ("muslim", 1), ("prophet", 1), ("muhammad", 1), ("throne", 1), ("imperial", 1),
        ("emperor", 1), ("reign", 1), ("accession", 1), ("majesty", 1),
    ],
    "hindu_epic": [
        ("mahabharata", 3), ("ramayana", 3), ("pandava", 3), ("kaurava", 3), ("arjuna", 3), ("krishna", 3),
        ("brahmin", 3), ("kshatriya", 3), ("upanishad", 3), ("yagna", 3), ("ashram", 3), ("moksha", 3),
        ("bhishma", 3), ("draupadi", 3), ("hanuman", 3), ("sita", 3), ("ravana", 3), ("kurukshetra", 3),
        ("brahma", 2), ("vishnu", 2), ("shiva", 2), ("rama", 2), ("vedas", 2), ("dharma", 2), ("karma", 2),
        ("avatar", 2), ("mandir", 2), ("puja", 2), ("rishi", 2), ("deva", 2), ("asura", 2),
        ("temple", 1), ("guru", 1), ("sage", 1),
    ],
    "christian_western": [
        ("crucifixion", 3), ("resurrection", 3), ("apostle", 3), ("cathedral", 3), ("baptism", 3), ("testament", 3),
        ("monastery", 3), ("pope", 3), ("crusade", 3), ("covenant", 3), ("disciples", 3), ("evangel", 3),
        ("jesus", 2), ("christ", 2), ("gospel", 2), ("bishop", 2), ("sermon", 2), ("scripture", 2), ("trinity", 2),
        ("salvation", 2), ("parish", 2), ("psalm", 2),
        ("bible", 1), ("church", 1), ("prayer", 1), ("heaven", 1), ("sin", 1), ("priest", 1),
    ],
    "mystery_thriller": [
        ("detective", 3), ("murder", 3), ("forensic", 3), ("alibi", 3), ("interrogation", 3), ("homicide", 3),
        ("blackmail", 3), ("assassin", 3), ("heist", 3), ("smuggle", 3), ("kidnap", 3), ("ransom", 3),
        ("suspect", 2), ("clue", 2), ("investigation", 2), ("evidence", 2), ("witness", 2), ("motive", 2),
        ("corpse", 2), ("inspector", 2), ("conspiracy", 2), ("poison", 2), ("spy", 2), ("trap", 2),
        ("thriller", 2), ("chase", 2), ("police", 2),
        ("crime", 1), ("mysterious", 1), ("hidden", 1), ("secret", 1), ("danger", 1), ("threat", 1),
    ],
    "psychological_thriller": [
        ("psychologist", 3), ("therapist", 3), ("psychotherapist", 3), ("psychotherapy", 3), ("psychiatrist", 3),
        ("psychiatric", 3), ("psychoanalysis", 3), ("manipulation", 3), ("obsession", 3), ("paranoia", 3),
        ("delusion", 3), ("gaslighting", 3), ("trauma", 3), ("hallucination", 3), ("disorder", 3), ("asylum", 3),
        ("therapy", 2), ("mental", 2), ("anxiety", 2), ("unstable", 2), ("breakdown", 2), ("identity", 2),
        ("subconscious", 2), ("unconscious", 2), ("repressed", 2), ("unreliable", 2), ("twisted", 2),
        ("patient", 2), ("session", 2),
        ("mind", 1), ("fear", 1), ("dark", 1), ("isolation", 1), ("silence", 1),
    ],
    "romance_love": [
        ("beloved", 3), ("soulmate", 3), ("heartbreak", 3), ("darling", 3), ("sweetheart", 3), ("romance", 3),
        ("passion", 2), ("desire", 2), ("embrace", 2), ("longing", 2), ("affection", 2), ("devotion", 2),
        ("jealousy", 2), ("attraction", 2), ("intimate", 2), ("tenderness", 2), ("courtship", 3), ("suitor", 3),
        ("engagement", 2), ("proposal", 2), ("marry", 2), ("lover", 2),
        ("kiss", 1), ("love", 1), ("heart", 1), ("wedding", 1), ("marriage", 1), ("feelings", 1),
    ],
    "fiction_adventure": [
        ("dragon", 3), ("dungeon", 3), ("wizard", 3), ("prophecy", 3), ("artifact", 3), ("portal", 3),
        ("sorcerer", 3), ("elves", 3), ("spaceship", 3), ("starship", 3),
        ("quest", 2), ("magic", 2), ("legend", 2), ("villain", 2), ("spell", 2), ("curse", 2), ("treasure", 2),
        ("realm", 2), ("warrior", 2), ("ancient", 2), ("planet", 2),
        ("hero", 1), ("journey", 1), ("adventure", 1), ("kingdom", 1), ("fate", 1), ("destiny", 1),
    ],
    "horror": [
        ("possessed", 3), ("specter", 3), ("spectre", 3), ("vampire", 3), ("werewolf", 3), ("paranormal", 3),
        ("occult", 3), ("ritual", 3), ("sacrifice", 3), ("crypt", 3), ("graveyard", 3), ("exorcism", 3),
        ("ghost", 2), ("haunted", 2), ("demon", 2), ("supernatural", 2), ("sinister", 2), ("monster", 2),
        ("fiend", 3), ("daemon", 3), ("undead", 3), ("ghoul", 3), ("phantom", 2), ("ghastly", 2), ("hideous", 2),
        ("terror", 1), ("darkness", 1), ("nightmare", 1), ("evil", 1), ("shadow", 1), ("dread", 1),
    ],
    "biography": [
        ("autobiography", 3), ("memoir", 3), ("recollection", 3), ("reminisce", 3), ("biographer", 3),
        ("obituary", 3), ("tribute", 3), ("portrait", 3),
        ("anecdote", 2), ("legacy", 2), ("achievement", 2), ("diary", 2), ("early life", 2), ("later years", 2),
        ("was born", 2), ("my father", 2), ("my mother", 2),
    ],
    "military_warfare": [
        ("battalion", 3), ("regiment", 3), ("artillery", 3), ("infantry", 3), ("cavalry", 3), ("siege", 3),
        ("garrison", 3), ("platoon", 3), ("admiral", 3), ("guerrilla", 3), ("brigade", 3),
        ("battle", 2), ("cannon", 2), ("fortress", 2), ("campaign", 2), ("navy", 2), ("fleet", 2), ("tactics", 2),
        ("combat", 2), ("troops", 2),
        ("war", 1), ("army", 1), ("soldier", 1), ("general", 1), ("weapon", 1), ("victory", 1),
    ],
    "historical_colonial": [
        ("viceroy", 3), ("annexation", 3), ("colonialism", 3), ("protectorate", 3), ("dominion", 3),
        ("east india", 3), ("raj", 3), ("imperialism", 3),
        ("colony", 2), ("colonial", 2), ("governor", 2), ("parliament", 2), ("occupation", 2), ("resistance", 2),
        ("treaty", 2), ("rebellion", 2), ("mutiny", 2),
        ("empire", 1), ("british", 1), ("french", 1), ("trade", 1), ("independence", 1), ("revolution", 1),
    ],
    "science_academic": [
        ("hypothesis", 3), ("molecule", 3), ("quantum", 3), ("relativity", 3), ("epistemology", 3), ("catalyst", 3),
        ("chromosome", 3), ("theorem", 3), ("et al", 3), ("equation", 3),
        ("natural selection", 3), ("species", 2), ("experiment", 2), ("atom", 2), ("evolution", 2), ("laboratory", 2), ("methodology", 2), ("specimen", 2),
        ("data", 2), ("protein", 2),
        ("theory", 1), ("biology", 1), ("chemistry", 1), ("physics", 1), ("mathematics", 1), ("research", 1),
    ],
    "philosophy": [
        ("epistemology", 3), ("ontology", 3), ("phenomenology", 3), ("dialectic", 3), ("metaphysics", 3),
        ("determinism", 3), ("empiricism", 3), ("rationalism", 3), ("existentialism", 3), ("stoic", 3),
        ("aristotle", 2), ("plato", 2), ("socrates", 2), ("kant", 2), ("nietzsche", 2), ("hegel", 2),
        ("free will", 2), ("consciousness", 2), ("virtue", 2),
        ("ethics", 1), ("morality", 1), ("logic", 1), ("existence", 1), ("truth", 1), ("perception", 1),
    ],
    # not in the original list: kept so self-help / personal-growth books are not forced into another genre
    "self_help": [
        ("self-improvement", 3), ("self help", 3), ("mindset", 3), ("productivity", 3), ("self-help", 3), ("habits", 3),
        ("procrastination", 3), ("self-discipline", 3),
        ("motivation", 2), ("goals", 2), ("you can", 2), ("you will", 2), ("your life", 2), ("success", 2),
        ("routine", 2), ("principle", 2),
        ("happiness", 1), ("growth", 1), ("advice", 1), ("lesson", 1),
    ],
}

MIN_DENSITY = 5.0          # weighted hits per 10,000 words below which no genre is "strong"
SECONDARY_RATIO = 0.6      # runner-up reported when it reaches 60% of the winner
CHAPTER_MIN_WORDS = 300
EXPOSITORY_GENRES = ("self_help", "science_academic", "philosophy")   # books that argue or teach, never narrate
STORY_GENRES = ("romance_love", "horror", "mystery_thriller", "psychological_thriller", "fiction_adventure")
STORY_MIN_QUOTES = 1.0     # quote marks per 100 words: below this a book is not dialogue-driven
STORY_MIN_SAID = 0.22      # speech verbs per 100 words
STORY_DISCOUNT = 0.2       # kept share of a genre's score when the writing style rules it out
BREADTH_TOP_SHARE = 0.5    # the two strongest keywords may carry this share of a genre before it is discounted
MIN_STORY_CONFIDENCE = 0.35  # a story's winner below this stays plain 'fiction'
MIN_EVIDENCE = 15.0        # corrected hits per 10k words a specific genre needs in a book-length text
CLOSE_RUNNER_UP = 0.6      # a story whose runner-up has this share of the winner's evidence is a mix: plain 'fiction'

_WORD = re.compile(r"[a-z][a-z'\-]+")
_QUOTE = re.compile(r"[\"“”]")
_SAID = re.compile(r"\b(?:said|asked|replied|whispered|shouted|cried|muttered|answered)\b", re.I)
_SECOND = re.compile(r"\b(?:you|your|yours|yourself)\b", re.I)
_THIRD = re.compile(r"\b(?:he|she|him|her|his)\b", re.I)
_CITE = re.compile(r"\(\s*[A-Z][a-z]+(?: et al\.?)?,? \d{4}\)|\[\d+\]|\bet al\b|\bFig(?:ure)?\.? \d")


def _compile(word: str) -> re.Pattern:
    w = re.escape(word.lower())
    if " " in word or "-" in word:
        return re.compile(rf"\b{w}\b")
    if len(word) <= 3:            # war, sin, spy, raj: only plurals, so "ward" or "since" never count
        return re.compile(rf"\b{w}(?:s|es)?\b")
    return re.compile(rf"\b{w}(?:s|es|ed|d|ing|er|ers)?\b")


_RX = {g: [(w, wt, _compile(w)) for w, wt in kws] for g, kws in GENRE_KEYWORDS.items()}
_LIST_SIZE = {g: sum(wt for _, wt in kws) for g, kws in GENRE_KEYWORDS.items()}
_MEAN_SIZE = sum(_LIST_SIZE.values()) / len(_LIST_SIZE)


@dataclass
class GenreResult:
    genre: str
    family: str
    confidence: float
    secondary: str | None = None
    scores: dict = field(default_factory=dict)          # genre -> final score (0..1)
    density: dict = field(default_factory=dict)         # genre -> weighted hits per 10k words
    top_keywords: list = field(default_factory=list)    # [(word, count, weight)] for the winner
    votes: dict = field(default_factory=dict)           # genre -> chapters won
    uncertain: bool = False
    method: str = "keywords"

    @property
    def label(self) -> str:
        return GENRE_LABELS.get(self.genre, self.genre)

    def report(self) -> str:
        top = sorted(self.scores.items(), key=lambda kv: -kv[1])[:3]
        s = f"{self.genre} ({self.confidence:.0%})"
        if self.secondary:
            s += f" · secondary: {self.secondary} ({self.scores.get(self.secondary, 0):.0%})"
        s += " · runners-up: " + ", ".join(f"{g} {v:.0%}" for g, v in top[1:]) if len(top) > 1 else ""
        return s


def _raw_scores(text: str) -> tuple[dict, dict, int]:
    low = text.lower()
    n_words = max(1, len(_WORD.findall(low)))
    raw, hits = {}, {}
    for g, kws in _RX.items():
        total, found = 0, []
        for w, wt, rx in kws:
            c = len(rx.findall(low))
            if c:
                total += c * wt
                found.append((w, c, wt))
        raw[g] = total
        hits[g] = sorted(found, key=lambda x: -(x[1] * x[2]))
    return raw, hits, n_words


def _normalise(raw: dict, n_words: int) -> dict:
    """weighted hits per 10k words, corrected for keyword-list size"""
    return {g: (v / n_words * 10000) / math.sqrt(_LIST_SIZE[g] / _MEAN_SIZE) for g, v in raw.items()}


def style_family(text: str) -> str:
    """fiction vs nonfiction from writing style, used when no genre keywords are strong enough"""
    n = max(50, len(_WORD.findall(text.lower())))
    per = lambda rx: len(rx.findall(text)) / n * 100
    fiction = 0.8 * (per(_QUOTE) / 2 + per(_SAID)) + 0.25 * per(_THIRD)
    nonfiction = 0.35 * per(_SECOND) + 2.0 * per(_CITE)
    return "fiction" if fiction >= nonfiction else "nonfiction"


def is_story(text: str) -> bool:
    """Dialogue-driven narrative: enough quote marks and speech verbs."""
    n = max(50, len(_WORD.findall(text.lower())))
    return len(_QUOTE.findall(text)) / n * 100 >= STORY_MIN_QUOTES and len(_SAID.findall(text)) / n * 100 >= STORY_MIN_SAID


def _breadth_factor(found: list) -> float:
    """1.0 when many keywords share the score, falling towards 0 as the top two carry all of it."""
    total = sum(c * wt for _, c, wt in found)
    if not total:
        return 1.0
    top = sum(c * wt for _, c, wt in found[:2]) / total
    return min(1.0, (1 - top) / (1 - BREADTH_TOP_SHARE))


def _adjust(dens: dict, hits: dict, story: bool, tbonus: dict | None = None) -> dict:
    """Density corrected for breadth and, in a story, for expository genres (unless the title claims one)."""
    out = {}
    for g, v in dens.items():
        found = hits[g]
        if story:                                  # generic words prove nothing in a narrative
            total = sum(c * wt for _, c, wt in found)
            found = [h for h in found if h[2] >= 2]
            v *= sum(c * wt for _, c, wt in found) / total if total else 0.0
        v *= _breadth_factor(found)
        if story and g in EXPOSITORY_GENRES and not (tbonus and tbonus[g]):
            v *= STORY_DISCOUNT
        if not story and g in STORY_GENRES:
            v *= STORY_DISCOUNT
        out[g] = v
    return out


class GenreClassifier:
    def __init__(self):
        self.clf = None
        self.embedder = None

    def classify(self, text: str, chapters: list[str] | None = None, title: str = "") -> GenreResult:
        raw, hits, n_words = _raw_scores(text)
        dens = _normalise(raw, n_words)
        story = is_story(text)

        # title hint
        tbonus = {g: 0.0 for g in GENRE_KEYWORDS}
        if title:
            tr, _, _ = _raw_scores(title)
            for g, v in tr.items():
                tbonus[g] = min(0.15, 0.05 * v)

        strongest = max(dens.values())             # keyword signal before corrections
        dens = _adjust(dens, hits, story, tbonus)
        total = sum(dens.values())

        # chapter votes
        votes = {g: 0 for g in GENRE_KEYWORDS}
        n_vote = 0
        for ch in chapters or []:
            if len(ch.split()) < CHAPTER_MIN_WORDS:
                continue
            r, h, nw = _raw_scores(ch)
            d = _adjust(_normalise(r, nw), h, story, tbonus)
            best = max(d, key=d.get)
            if d[best] > 0:
                votes[best] += 1
                n_vote += 1

        if total <= 0 or strongest < MIN_DENSITY:
            fam = style_family(text)
            return GenreResult(fam, FAMILY_OF.get(fam, "general"), 0.0, None,
                               {g: 0.0 for g in GENRE_KEYWORDS}, {g: round(v, 2) for g, v in dens.items()},
                               [], votes, uncertain=True, method="style")

        final = {}
        for g in GENRE_KEYWORDS:
            share = dens[g] / total
            vshare = votes[g] / n_vote if n_vote else share
            final[g] = 0.65 * share + 0.35 * vshare + tbonus[g]
        norm = sum(final.values()) or 1.0          # title bonus can push the total above 1: rescale to shares
        final = {g: round(v / norm, 4) for g, v in final.items()}
        ranked = sorted(final, key=final.get, reverse=True)
        top, second = ranked[0], ranked[1]
        secondary = second if final[second] >= SECONDARY_RATIO * final[top] else None
        uncertain = final[top] < 0.35 or (final[second] / final[top] > 0.85)
        rival = max(v for g, v in dens.items() if g != top)
        if dens[top] < MIN_EVIDENCE or (story and (final[top] < MIN_STORY_CONFIDENCE
                                                   or rival >= CLOSE_RUNNER_UP * dens[top])):
            plain = "fiction" if story else "nonfiction"
            return GenreResult(plain, FAMILY_OF.get(plain, "general"), 0.0, top, final,
                               {g: round(v, 2) for g, v in dens.items()}, hits[top][:8], votes, True, "style")
        return GenreResult(top, FAMILY_OF.get(top, "general"), final[top], secondary, final,
                           {g: round(v, 2) for g, v in dens.items()}, hits[top][:8], votes, uncertain)

    # backwards-compatible API
    def predict(self, text: str) -> str:
        if self.clf is not None and self.embedder is not None:
            return str(self.clf.predict(self.embedder.encode([text]))[0])
        return self.classify(text).genre

    def predict_proba(self, text: str) -> dict:
        return self.classify(text).scores

    def fit(self, texts, labels, embedder):  # optional supervised version
        from importlib import import_module
        try:
            LogisticRegression = import_module("sklearn.linear_model").LogisticRegression
        except (ImportError, AttributeError) as exc:
            raise ImportError("The supervised classifier requires scikit-learn; install it with 'pip install scikit-learn'.") from exc
        self.embedder = embedder
        self.clf = LogisticRegression(max_iter=1000).fit(embedder.encode(texts), labels)
        return self


# ---------------------------------------------------------------------------------------------------------------------
# LLM tie-break (used by the pipeline only when GenreResult.uncertain and a model is loaded)
# ---------------------------------------------------------------------------------------------------------------------
def llm_tiebreak(generator, result: GenreResult, samples: list[str]) -> str | None:
    ranked = sorted(result.scores.items(), key=lambda kv: -kv[1])
    if not ranked or ranked[0][1] <= 0:               # no keyword signal at all: let the model choose from every genre
        candidates = list(GENRE_KEYWORDS)
    else:
        candidates = [g for g, _ in ranked[:4]]
    for extra in ("fiction", "nonfiction"):
        if extra not in candidates:
            candidates.append(extra)
    options = "\n".join(f"- {g}: {GENRE_LABELS.get(g, g)}" for g in candidates)
    passages = "\n\n".join(f"PASSAGE {i + 1}:\n{s}" for i, s in enumerate(samples))
    user = (f"Which ONE genre label fits this book best?\n{options}\n\n{passages}\n\n"
            "Answer with the label only (for example: mystery_thriller).")
    try:
        ans = (generator.chat("You classify books by genre. Reply with one label only.", user,
                              max_new_tokens=12, temperature=0.0) or "").lower()
    except Exception:
        return None
    for g in sorted(candidates, key=len, reverse=True):
        if g in ans or GENRE_LABELS.get(g, "@@").lower() in ans:
            return g
    return None