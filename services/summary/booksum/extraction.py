"""Cheap, model-free information extraction: narrative-function scores, entities, relation cues.
Heuristic by design (stage-1 'cheap scoring' of the adaptive pipeline).  Swap in BookNLP / an NER model for Version B."""
from __future__ import annotations
import re
from collections import defaultdict
from .profiles import FUNCTIONS


def _rx(words):
    parts = []
    for w in sorted(words, key=len, reverse=True):
        if w.endswith("$"):
            parts.append(re.escape(w[:-1]) + r"(?:s|es|ed|d|ing)?\b")
        else:
            parts.append(re.escape(w) + r"\w*")
    return re.compile(r"\b(?:" + "|".join(parts) + ")", re.I)


LEX = {
    "clue": ["clue", "footprint", "fingerprint", "evidence", "trace$", "letter", "hidden", "ledger", "bloodstain", "alibi",
             "witness", "testif", "motive", "torn", "discover", "found$", "smear", "photograph", "diary", "test$", "tests showed"],
    "revelation": ["reveal", "confess", "realis", "realiz", "truth", "secret", "discover", "uncover", "admit", "prove$",
                   "proved", "identity", "explain", "learn", "turned out"],
    "suspect": ["suspect", "accus", "alibi", "lied", "lie$", "liar", "nervous", "denied", "deny", "guilty", "suspicio",
                "blame", "chief suspect"],
    "conflict": ["argu", "quarrel", "fight", "attack", "threat", "struggle", "enemy", "rival", "refus", "clash", "battle",
                 "chase", "danger", "confront", "stormed", "violent", "fled", "flee", "broke with", "demand"],
    "threat": ["threat", "danger", "shadow", "follow$", "stalk", "trap$", "ambush", "warn", "deadline", "kill", "weapon",
               "gun$", "knife", "blood", "poison", "cut the", "blackmail", "frighten"],
    "relationship": ["love$", "loved", "kiss", "marri", "wife", "husband", "brother", "sister", "father", "mother",
                     "daughter", "nephew", "uncle", "aunt", "friend", "trust", "betray", "lover", "engag", "embrac",
                     "jealous", "forgiv", "grew close", "comfort", "confide", "begged"],
    "emotion": ["felt", "heart$", "tear$", "wept", "afraid", "horror", "fear$", "joy", "grief", "anger", "angry", "lonely",
                "longing", "hope$", "despair", "shaken", "frighten", "broke down", "stared"],
    "worldbuilding": ["kingdom", "realm", "magic", "spell", "ancient", "dragon", "prophec", "rune$", "empire", "guild",
                      "temple", "throne", "clan$", "mage$", "sorcer", "artifact", "curse", "wizard", "elf", "elves"],
    "faction": ["guild", "order of", "clan$", "council", "alliance", "army", "rebel", "legion", "brotherhood", "faction",
                "coven"],
    "power": ["power", "magic", "spell", "curse", "ability", "gift$", "sword", "artifact", "relic", "enchant"],
    "location": ["town", "city", "village", "mountain", "river", "forest", "castle", "manor", "harbo", "island", "tower",
                 "estate", "library", "cellar", "garden", "hall$", "inn$", "bridge", "marsh", "prison", "study$"],
    "history": ["war$", "treaty", "revolution", "century", "centuries", "empire", "king$", "queen", "parliament", "crown",
                "colony", "battle", "regime", "republic", "siege", "dynasty", "years ago"],
    "politics": ["council", "parliament", "minister", "senate", "treaty", "election", "governor", "tax", "law$", "laws",
                 "rebel", "lord$", "general$", "vote", "regime", "crown"],
    "turning": ["suddenly", "at last", "finally", "for the first time", "never again", "everything changed", "decided",
                "vow", "realis", "realiz", "died", "dead", "killed", "arriv", "arrest", "inherit", "retire", "vanish",
                "disappear", "collapsed", "broke down", "confess", "fled", "seiz", "caught", "put out"],
    "death": ["die$", "died", "dead", "death", "murder", "kill", "corpse", "body", "funeral", "poison", "slain", "execut"],
    "theme": ["justice", "truth", "power", "betray", "loyalty", "guilt", "greed", "freedom", "fate", "honor", "honour",
              "sacrifice", "revenge", "redemption", "family", "loss", "trust", "secret", "debt", "inherit", "money",
              "suspicio"],
    # ---- expository functions (nonfiction / history / science) ----
    "argument": ["argu", "claim$", "contend", "maintain$", "thesis", "the point is", "we should", "must be", "the key is",
                 "the problem is", "the reason", "in other words", "this means", "the author", "i believe", "my view"],
    "concept": ["concept", "idea$", "principle", "framework", "model$", "theory", "notion", "approach", "strategy",
                "system$", "method", "law of", "rule of"],
    "definition": ["is defined as", "refers to", "is called", "known as", "means that", "definition", "we call",
                   "is the term", "is a type of", "consists of"],
    "evidence": ["evidence", "data", "study", "studies", "research", "experiment", "survey", "statistic", "percent",
                 "per cent", "%", "measured", "observed", "sample$", "results show", "according to", "records show",
                 "documents", "sources"],
    "example": ["for example", "for instance", "such as", "consider", "imagine", "case of", "illustrat", "story of",
                "take the"],
    "recommendation": ["you should", "you can", "you must", "try to", "start by", "make sure", "avoid", "remember to",
                       "the best way", "instead of", "habit", "practice$", "step$", "focus on", "we need to"],
    "conclusion": ["therefore", "thus", "in conclusion", "in short", "ultimately", "the lesson", "this shows",
                   "this suggests", "we can conclude", "the result is", "the takeaway", "above all", "in the end"],
    "limitation": ["however", "limitation", "limited", "not always", "does not", "cannot", "uncertain", "unclear",
                   "assumption", "caveat", "exception", "critics", "may not", "remains unknown", "only when"],
    "finding": ["found that", "showed that", "shows that", "discovered that", "revealed that", "demonstrated",
                "confirmed", "result$", "finding", "significant", "correlat", "increase$", "decrease$", "reduced"],
    "mechanism": ["process", "mechanism", "function$", "produces", "converts", "interact", "causes the", "leads to",
                  "depends on", "regulat", "stage$", "cycle", "structure", "pathway", "reaction", "equation", "formula"],
    "cause": ["because", "since", "due to", "caused by", "as a result of", "owing to", "led to", "in order to",
              "so that", "motive", "reason", "wanted to", "hoped to", "out of fear", "driven by", "prompted"],
    "consequence": ["as a result", "consequently", "so that", "therefore", "led to", "resulted in", "which meant",
                    "afterward", "after that", "in response", "forced", "ended", "caused", "outcome", "impact"],
    "interpretation": ["historians", "scholars", "argue that", "interpret", "suggests that", "perhaps", "likely",
                       "probably", "it seems", "arguably", "debate", "view that", "in hindsight", "legacy"],
    "person_role": ["leader", "president", "emperor", "king$", "queen", "general$", "minister", "founder", "scientist",
                    "inventor", "author", "born", "became", "served as", "appointed", "elected", "ruled", "led the",
                    "commanded", "wife", "husband", "son of", "daughter of", "protagonist"],
    # ---- genre-specific functions ----
    "psyche": ["therap", "psychotherap", "psychiatr", "psycholog", "trauma", "obsess", "paranoi", "delusion",
               "hallucinat", "manipulat", "gaslight", "anxiety", "depress", "breakdown", "repress", "subconscious",
               "unconscious", "memor", "guilt", "fantas", "identity", "mental", "madness", "insan", "suicid", "silence",
               "denial", "projection", "childhood"],
    "faith": ["god$", "gods", "goddess", "allah", "lord$", "pray", "worship", "sacred", "holy", "divine", "scripture",
              "temple", "church", "mosque", "dharma", "karma", "moksha", "sin$", "sins", "salvation", "prophet", "faith",
              "belief", "ritual", "blessing", "heaven", "hell$", "soul", "spirit", "miracle", "avatar", "covenant"],
    "warfare": ["battle", "war$", "wars", "army", "armies", "troops", "soldier", "regiment", "battalion", "cavalry",
                "infantry", "artillery", "siege", "fleet", "navy", "campaign", "invasion", "invad", "conquer",
                "garrison", "commander", "general$", "retreat", "ambush", "fortress", "weapon", "cannon", "victory",
                "defeat"],
}
RX = {f: _rx(w) for f, w in LEX.items()}
CAUSAL = RX["cause"]
HEDGE = re.compile(r"\b(?:may|might|could|perhaps|possibly|probably|likely|unlikely|suggests?|seems?|appears?|"
                   r"allegedly|reportedly|rumou?red|believed|uncertain|unclear|maybe)\b", re.I)
CHRONO = re.compile(
    r"\b(1[0-9]{3}|20[0-9]{2})\b|\b(?:next|that|every|each|the following)\s+(?:morning|night|day|evening|week|year)\b|"
    r"\b(?:years?|weeks?|days?|months?)\s+(?:later|earlier|before|ago)\b|\b(?:at|by)\s+(?:dawn|midnight|dusk|noon)\b|"
    r"\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|"
    r"september|october|november|december)\b|\bo'clock\b|\bthe (?:first|second|third|fourth|fifth) (?:morning|day|night)\b|"
    r"\bat dawn\b|\bfor the first time\b", re.I)
EVENT_VERBS = _rx(["found$", "discover", "kill", "die$", "arriv", "leav", "left$", "steal", "stole", "escap", "confess",
                   "declar", "attack", "marri", "met$", "meet", "decid", "vow", "burn", "destroy", "return", "reveal",
                   "accus", "arrest", "lock", "hid$", "hide", "ran$", "fled", "murder", "poison", "vanish", "cut$",
                   "seiz", "caught", "inherit", "retire", "broke", "realis", "realiz", "admit", "testif", "pinned",
                   "wrote", "signed", "refill", "dismiss", "begged", "confront", "captur", "orders"])
OBJECT_WORDS = _rx(["letter", "ledger", "key$", "knife", "lantern", "ring$", "map$", "sword", "portrait", "photograph",
                    "decanter", "bag$", "candlestick", "diary", "coat$", "will$", "footprint", "telephone", "brandy"])

REL_CUES = {
    "family": _rx(["wife", "husband", "brother", "sister", "father", "mother", "daughter", "nephew", "uncle", "aunt"]),
    "romantic": _rx(["love$", "loved", "kiss", "marri", "lover", "engag", "embrac", "wedding"]),
    "hostile": _rx(["quarrel", "argu", "accus", "threat", "hate", "attack", "struggle", "confront", "suspect", "broke with",
                    "blame", "betray", "stormed"]),
    "alliance": _rx(["trust", "help", "comfort", "ally", "thank", "confide", "protect", "forgiv", "grew close", "begged",
                     "agreed to speak"]),
}
POLARITY = {"family": 0, "romantic": 1, "alliance": 1, "hostile": -1}

TITLES = ["Inspector", "Dr", "Doctor", "Mr", "Mrs", "Miss", "Ms", "Lady", "Lord", "Sir", "Captain", "Detective", "Professor"]
STOPCAP = set("""The A An He She It They We You I His Her Their Its This That These Those In On At By For With From As But And Or If So
Then There Here When Where While After Before During Outside Inside Behind Back Now Later Nobody Nothing Everyone Someone
Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October
November December What Why Who How Which Not No Yes Once Each Every Some Any All One Two Three Dr Mr Mrs Ms""".split()) | set(TITLES)
PLACE_WORDS = {"House", "Manor", "Hall", "Village", "Harbour", "Harbor", "Castle", "Bridge", "Inn", "River", "Street", "Island",
               "Hospital", "Prison", "Church", "Kingdom", "Forest", "City", "Town", "Tower"}
CAP_SEQ = re.compile(r"\b(?:(?:Inspector|Dr\.?|Doctor|Mr\.?|Mrs\.?|Miss|Ms\.?|Lord|Lady|Sir|Captain|Detective|Professor)\s+)?"
                     r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}")
APPOS = re.compile(r"\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?),\s+((?:the|a|an)\s[a-z' \-]{3,40}?)(?=,|\.)")


def _score(rx, text, k=0.6):
    return min(1.0, k * len(rx.findall(text)))


def function_scores(text: str) -> dict:
    out = {}
    for f in FUNCTIONS:
        if f == "chronology":
            s = _score(CHRONO, text)
        elif f == "theme":
            s = _score(RX[f], text, 0.5)
        else:
            s = _score(RX[f], text)
        if s > 0:
            out[f] = round(s, 3)
    return out


class EntityExtractor:
    """Stateful (call in reading order).  Resolves 'Hale'/'Edmund Hale' via an alias table; ambiguous aliases resolve to the
    most-mentioned canonical name *so far* (no look-ahead)."""

    def __init__(self):
        self.alias: dict[str, list[str]] = defaultdict(list)
        self.count: dict[str, int] = defaultdict(int)
        self.kind: dict[str, str] = {}

    def _resolve(self, tok):
        c = self.alias.get(tok)
        return max(c, key=lambda n: self.count[n]) if c else None

    def _register(self, toks, kind):
        full = " ".join(toks)
        self.kind.setdefault(full, kind)
        for a in set(toks):
            if full not in self.alias[a]:
                self.alias[a].append(full)
        self.alias[full] = [full]
        return full

    def extract(self, sent: str):
        """-> list of (canonical_name, kind, char_start)"""
        found = []
        for m in CAP_SEQ.finditer(sent):
            raw, start = m.group(0), m.start()
            toks = [t for t in re.split(r"\s+", raw) if t.rstrip(".") not in TITLES]
            initial = start == 0 or sent[:start].strip(" \"“‘'") == ""
            while toks and toks[0] in STOPCAP:
                toks = toks[1:]
                initial = False if toks else initial
            if not toks or all(t in STOPCAP for t in toks):
                continue
            if len(toks) == 1:
                known = self._resolve(toks[0])
                if known is None and initial:
                    continue
                name = known or self._register(toks, "person")
            else:
                kind = "place" if toks[-1] in PLACE_WORDS else "person"
                name = self._resolve(" ".join(toks)) or self._register(toks, kind)
            self.count[name] += 1
            found.append((name, self.kind.get(name, "person"), start))
        return found


def relation_pairs(sent: str, ents):
    """Typed relations where a cue lies *between* two person mentions (A <cue> B) -> list of (a, b, type, polarity)."""
    persons = [(n, s) for n, k, s in ents if k == "person"]
    out = []
    if len(persons) < 2:
        return out
    for rtype, rx in REL_CUES.items():
        for m in rx.finditer(sent):
            before = [p for p in persons if p[1] < m.start()]
            after = [p for p in persons if p[1] > m.start()]
            if before and after and before[-1][0] != after[0][0]:
                out.append((before[-1][0], after[0][0], rtype, POLARITY[rtype]))
    return out


def appositives(sent: str, extractor: EntityExtractor):
    out = []
    for m in APPOS.finditer(sent):
        name = extractor._resolve(m.group(1).split()[-1]) or extractor._resolve(m.group(1))
        if name and extractor.kind.get(name) == "person":
            out.append((name, m.group(2).strip()))
    return out


def event_score(text: str, n_entities: int) -> float:
    return round(min(1.0, 0.35 * len(EVENT_VERBS.findall(text)) + 0.12 * n_entities), 3)