"""Pluggable model back-ends.

Version A = dependency-light:
    hashing embeddings + extractive generator (no model download, no GPU)

Version B = free, open-weight models run locally with Hugging Face transformers:
    Qwen3 instruct models (default, Apache-2.0), FLAN-T5, or any other HF causal / seq2seq model
    sentence-transformers embeddings (optional)

Version B requires:
    pip install torch "transformers>=4.51" accelerate
    pip install sentence-transformers            # only for SBertEmbedder

Version C = Ollama (recommended on small GPUs such as a 4 GB GTX 1650): the same Qwen3 model run by the Ollama app
(llama.cpp), typically 3-5x faster than 4-bit transformers. Install from https://ollama.com, then once:
    ollama pull qwen3:4b

Everything runs on your own machine: no API key, no rate limit, no token limit beyond the model's context window.
"""

from __future__ import annotations

import hashlib
import importlib
import re

import numpy as np  # type: ignore[import-not-found]

try:
    HashingVectorizer = importlib.import_module("sklearn.feature_extraction.text").HashingVectorizer
except ModuleNotFoundError:
    class _FallbackFeatureMatrix:
        def __init__(self, values):
            self.values = values

        def toarray(self):
            return self.values

    class HashingVectorizer:
        """Minimal fallback for environments without scikit-learn."""

        def __init__(self, n_features=2048, analyzer=None, alternate_sign=False, norm="l2", dtype=np.float32):
            self.n_features = n_features
            self.analyzer = analyzer
            self.alternate_sign = alternate_sign
            self.norm = norm

        def transform(self, texts):
            rows = []
            for text in texts:
                values = np.zeros(self.n_features, dtype=np.float32)
                for token in self.analyzer(text):
                    digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
                    index = int.from_bytes(digest, "big") % self.n_features
                    sign = -1 if self.alternate_sign and digest[-1] & 1 else 1
                    values[index] += sign
                if self.norm == "l2" and values.any():
                    values /= np.linalg.norm(values)
                rows.append(values)
            return _FallbackFeatureMatrix(np.asarray(rows, dtype=np.float32))


from .utils import content_tokens


# =====================================================================================================================
# EMBEDDERS
# =====================================================================================================================

class Embedder:
    dim: int = 0
    name = "base"

    def encode(self, texts: list[str]) -> np.ndarray:
        raise NotImplementedError


class HashingEmbedder(Embedder):
    """Stateless lexical embedding."""

    name = "hashing"

    def __init__(self, dim: int = 2048):
        self.dim = dim
        self.vec = HashingVectorizer(n_features=dim, analyzer=self._analyze, alternate_sign=False, norm="l2",
                                     dtype=np.float32)

    @staticmethod
    def _analyze(text: str):
        t = content_tokens(text)
        return t + [a + "_" + b for a, b in zip(t, t[1:])]

    def encode(self, texts, batch_size: int = 512):
        """Dense float32 vectors, built in batches so a huge chapter never needs one giant temporary array."""
        if not texts:
            return np.zeros((0, self.dim), dtype=np.float32)
        out = np.empty((len(texts), self.dim), dtype=np.float32)
        for i in range(0, len(texts), batch_size):
            out[i:i + batch_size] = self.vec.transform(texts[i:i + batch_size]).toarray()
        return out


class SBertEmbedder(Embedder):
    name = "sbert"

    def __init__(self, model="sentence-transformers/all-MiniLM-L6-v2"):
        sentence_transformers = importlib.import_module("sentence_transformers")
        self.m = sentence_transformers.SentenceTransformer(model)
        self.dim = self.m.get_sentence_embedding_dimension()

    def encode(self, texts):
        return np.asarray(self.m.encode(texts, normalize_embeddings=True), dtype=np.float32)


# =====================================================================================================================
# GENERATORS
# =====================================================================================================================

class Generator:
    name = "base"
    can_write = False      # True when chat() can write free-form paragraphs

    def realize(self, sentences: list[str], context: str = "", tier: int = 1) -> list[str]:
        raise NotImplementedError

    def chat(self, system: str, user: str, max_new_tokens: int = 512, temperature: float = 0.0) -> str | None:
        """Free-form generation for the paragraph writer. None = this backend cannot write."""
        return None


class ExtractiveGenerator(Generator):
    """Version A: source sentences are returned unchanged; the writer falls back to extractive paragraphs."""

    name = "extractive"

    def realize(self, sentences, context="", tier=1):
        return list(sentences)


# Default model ladder (all free, open weights, Apache-2.0). Picked automatically from your hardware.
MODEL_LADDER = [
    # (min GPU memory in GB, model id)
    (20.0, "Qwen/Qwen3-8B"),
    (10.0, "Qwen/Qwen3-4B-Instruct-2507"),
    (0.0, "Qwen/Qwen3-1.7B"),
]
# On CPU the model lives in normal RAM (16-bit weights): (min FREE RAM in GB, model id)
CPU_LADDER = [
    (4.5, "Qwen/Qwen3-1.7B"),   # ~3.4 GB of weights
    (0.0, "Qwen/Qwen3-0.6B"),   # ~1.2 GB of weights, for low-memory laptops
]
# rough 16-bit weight sizes, used to warn before a load that cannot fit
MODEL_GB = {"Qwen/Qwen3-0.6B": 1.2, "Qwen/Qwen3-1.7B": 3.4, "Qwen/Qwen3-4B-Instruct-2507": 8.0,
            "Qwen/Qwen3-4B": 8.0, "Qwen/Qwen3-8B": 16.4}


def free_ram_gb() -> float | None:
    """Currently available system RAM in GB (None if it cannot be measured)."""
    try:
        psutil = importlib.import_module("psutil")
        return round(psutil.virtual_memory().available / 1e9, 1)
    except ModuleNotFoundError:
        pass
    try:
        import ctypes
        if hasattr(ctypes, "windll"):                       # Windows without psutil
            class _MS(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            st = _MS()
            st.dwLength = ctypes.sizeof(_MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st))
            return round(st.ullAvailPhys / 1e9, 1)
    except Exception:
        pass
    try:                                                    # Linux
        with open("/proc/meminfo") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    return round(int(line.split()[1]) / 1e6, 1)
    except OSError:
        pass
    return None


def _has_bitsandbytes() -> bool:
    try:
        importlib.import_module("bitsandbytes")
        return True
    except Exception:
        return False


def detect_hardware() -> dict:
    """{'device', 'vram_gb', 'ram_gb', 'gpu_name', 'cc' (compute capability), 'bnb' (bitsandbytes installed)}"""
    ram = free_ram_gb()
    base = {"device": "cpu", "vram_gb": 0.0, "ram_gb": ram, "gpu_name": "", "cc": (0, 0), "bnb": False}
    try:
        torch = importlib.import_module("torch")
    except ModuleNotFoundError:
        return base
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        vram = round(props.total_memory / 1e9, 1)
        return {**base, "device": "cuda" if vram >= 3.5 else "cpu", "vram_gb": vram, "gpu_name": props.name,
                "cc": (props.major, props.minor), "bnb": _has_bitsandbytes()}
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return {**base, "device": "mps"}
    return base


def pick_model_plan(hw: dict | None = None) -> dict:
    """{'model': id, 'four_bit': bool} - the best free model this machine can actually hold.

    GPU >= 20 GB                    -> Qwen3-8B (16-bit)
    GPU >= 10 GB                    -> Qwen3-4B-Instruct-2507 (16-bit)
    GPU 3.5-10 GB + bitsandbytes    -> Qwen3-4B-Instruct-2507 in 4-bit (~2.6 GB, fits a 4 GB GTX/RTX card)
    GPU 3.5-10 GB, no bitsandbytes  -> Qwen3-1.7B (16-bit)
    CPU, >= 4.5 GB free RAM         -> Qwen3-1.7B
    CPU, less                       -> Qwen3-0.6B"""
    hw = hw or detect_hardware()
    if hw["device"] == "cuda":
        v = hw["vram_gb"]
        if v >= 20:
            return {"model": "Qwen/Qwen3-8B", "four_bit": False}
        if v >= 10:
            return {"model": "Qwen/Qwen3-4B-Instruct-2507", "four_bit": False}
        if hw.get("bnb"):
            return {"model": "Qwen/Qwen3-4B-Instruct-2507", "four_bit": True}
        return {"model": "Qwen/Qwen3-1.7B", "four_bit": False}
    ram = hw.get("ram_gb")
    if ram is None or ram >= CPU_LADDER[0][0]:
        return {"model": CPU_LADDER[0][1], "four_bit": False}
    return {"model": CPU_LADDER[-1][1], "four_bit": False}


def pick_default_model(hw: dict | None = None) -> str:
    return pick_model_plan(hw)["model"]


def _dtype_kwarg(transformers) -> str:
    """transformers >= 4.56 renamed `torch_dtype` to `dtype`."""
    try:
        major, minor = (int(x) for x in transformers.__version__.split(".")[:2])
        return "dtype" if (major, minor) >= (4, 56) else "torch_dtype"
    except ValueError:
        return "torch_dtype"


_THINK = re.compile(r"<think>.*?</think>", re.S)


class HFGenerator(Generator):
    """Version B: local Hugging Face model.

    model="auto" picks the best free Qwen3 model your hardware can run (see pick_model_plan):
        GPU >= 20 GB                 -> Qwen/Qwen3-8B
        GPU >= 10 GB                 -> Qwen/Qwen3-4B-Instruct-2507
        GPU 3.5-10 GB + bitsandbytes -> Qwen/Qwen3-4B-Instruct-2507 in 4-bit
        GPU 3.5-10 GB                -> Qwen/Qwen3-1.7B
        CPU, >= 4.5 GB free RAM      -> Qwen/Qwen3-1.7B
        CPU, less free RAM           -> Qwen/Qwen3-0.6B
    Weights are loaded in 16-bit precision (half the memory of 32-bit) with low_cpu_mem_usage.
    Any other HF model id works too (e.g. Qwen/Qwen3-4B-Instruct-2507 on CPU if you have the RAM and patience,
    or google/flan-t5-base for the old behaviour).
    """

    name = "hf"

    def __init__(self, model="auto", max_new_tokens=64, device=None, load_in_4bit=False):
        transformers = importlib.import_module("transformers")
        torch = importlib.import_module("torch")

        hw = detect_hardware()
        if model in (None, "", "auto"):
            plan = pick_model_plan(hw)
            model, load_in_4bit = plan["model"], (load_in_4bit or plan["four_bit"])
        self.model_id = model
        self.device = device or hw["device"]
        if load_in_4bit and self.device != "cuda":
            print("⚠️  4-bit loading needs an NVIDIA GPU; loading in 16-bit instead.", flush=True)
            load_in_4bit = False
        if load_in_4bit and not hw.get("bnb"):
            print("⚠️  4-bit needs bitsandbytes (pip install bitsandbytes); loading in 16-bit instead.", flush=True)
            load_in_4bit = False

        if self.device == "cuda":
            mem = f"{hw['gpu_name']}, {hw['vram_gb']} GB VRAM"
        else:
            mem = f"{hw['ram_gb']} GB RAM free" if hw.get("ram_gb") is not None else "RAM unknown"
        print(f"🤖 Loading model: {model} on {self.device} ({mem})" + (" in 4-bit" if load_in_4bit else ""),
              flush=True)
        need = MODEL_GB.get(model)
        if need and load_in_4bit:
            need = round(need * 0.32, 1)
        if self.device == "cpu" and need and hw.get("ram_gb") is not None and hw["ram_gb"] < need + 1.0:
            print(f"⚠️  {model} needs about {need + 1.0:.1f} GB free RAM but only {hw['ram_gb']} GB is free. "
                  "Close other apps (browser, editor tabs) or use --model Qwen/Qwen3-0.6B / --model none.", flush=True)
        if self.device == "cuda" and need and hw["vram_gb"] < need + 0.6:
            print(f"⚠️  {model} needs about {need + 0.6:.1f} GB of GPU memory and the card has {hw['vram_gb']} GB. "
                  "Try --4bit or a smaller model.", flush=True)

        cfg = transformers.AutoConfig.from_pretrained(model)
        self.seq2seq = bool(getattr(cfg, "is_encoder_decoder", False))
        self.tok = transformers.AutoTokenizer.from_pretrained(model)

        dk = _dtype_kwarg(transformers)
        kwargs = {"low_cpu_mem_usage": True}      # stream weights in, never hold two full copies in RAM
        if self.device == "cuda":
            # bfloat16 only on Ampere (RTX 30xx) or newer; GTX 10xx/16xx and RTX 20xx use float16
            half = torch.bfloat16 if hw["cc"][0] >= 8 else torch.float16
            kwargs[dk] = half
            kwargs["device_map"] = {"": 0}        # weights go straight to the GPU, not through system RAM
            if load_in_4bit:
                # GTX 16xx cards are known to produce NaN/garbage with float16 maths; weights stay 4-bit
                # (memory unchanged) but the arithmetic runs in float32 there - slower, always correct
                compute = torch.float32 if "GTX 16" in hw.get("gpu_name", "") else half
                kwargs["quantization_config"] = transformers.BitsAndBytesConfig(
                    load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=compute,
                    bnb_4bit_use_double_quant=True)
        elif self.device == "mps":
            kwargs[dk] = torch.float16
        else:
            kwargs[dk] = torch.bfloat16          # 16-bit on CPU: half the RAM of float32, same output quality

        cls = transformers.AutoModelForSeq2SeqLM if self.seq2seq else transformers.AutoModelForCausalLM
        self.m = cls.from_pretrained(model, **kwargs)
        if self.device == "mps":
            self.m.to("mps")
        self.m.eval()

        if self.tok.pad_token_id is None and self.tok.eos_token_id is not None:
            self.tok.pad_token = self.tok.eos_token

        self.max_new = max_new_tokens
        self.torch = torch
        self.has_chat_template = bool(getattr(self.tok, "chat_template", None)) and not self.seq2seq
        self.can_write = True

        mml = getattr(self.tok, "model_max_length", 4096) or 4096
        self.max_input_tokens = 1024 if self.seq2seq else int(min(mml, 32768))

        print("✅ Model loaded.", flush=True)

    # ---------------- low level ----------------
    def _generate(self, prompt_text: str, max_new_tokens: int, temperature: float = 0.0) -> str:
        enc = self.tok(prompt_text, return_tensors="pt", truncation=True,
                       max_length=self.max_input_tokens).to(self.m.device)
        gen_kwargs = dict(max_new_tokens=max_new_tokens, repetition_penalty=1.05,
                          pad_token_id=self.tok.pad_token_id)
        if temperature and temperature > 0:
            gen_kwargs.update(do_sample=True, temperature=temperature, top_p=0.9)
        else:
            gen_kwargs.update(do_sample=False)
        with self.torch.no_grad():
            out = self.m.generate(**enc, **gen_kwargs)
        if not self.seq2seq:
            out = out[:, enc["input_ids"].shape[1]:]
        text = self.tok.decode(out[0], skip_special_tokens=True)
        return _THINK.sub("", text).replace("<think>", "").replace("</think>", "").strip()

    # ---------------- paragraph writer API ----------------
    def chat(self, system, user, max_new_tokens=512, temperature=0.0):
        if self.has_chat_template:
            messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
            try:   # Qwen3 hybrid models: switch off the <think> reasoning block
                prompt = self.tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True,
                                                      enable_thinking=False)
            except TypeError:
                prompt = self.tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        else:
            prompt = f"{system}\n\n{user}"
        return self._generate(prompt, max_new_tokens, temperature)

    # ---------------- old per-sentence API (cfg.sentence_rewrite=True) ----------------
    def realize(self, sentences, context="", tier=1):
        res = []
        for s in sentences:
            user = ("Rewrite the sentence as one concise, factual summary sentence. Keep every important name. "
                    "Do not add information.\n")
            if tier >= 2 and context:
                user += f"Known story facts: {context}\n"
            user += f"Sentence: {s}\nSummary sentence:"
            try:
                out = self.chat("You rewrite sentences faithfully.", user, max_new_tokens=self.max_new)
                res.append(out.split("\n")[0].strip() or s)
            except Exception as e:  # never lose a sentence because of a model error
                print(f"  ⚠️ generation error: {e}", flush=True)
                res.append(s)
        return res


# =====================================================================================================================
# OLLAMA ENGINE  (recommended on small GPUs: same Qwen3 model, llama.cpp runtime, ~3-5x faster than 4-bit transformers)
# =====================================================================================================================
OLLAMA_HOST = "http://localhost:11434"
# "qwen3:4b" on Ollama is now the THINKING-only 2507 build: it writes long hidden reasoning before every answer
# (slow) and with thinking switched off the reasoning leaks into the summary. The instruct build answers directly.
OLLAMA_DEFAULT_MODEL = "qwen3:4b-instruct"


def _ollama_request(host: str, path: str, payload: dict | None = None, timeout: float = 600.0) -> dict:
    import json
    import urllib.request
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(host.rstrip("/") + path, data=data, method="POST" if data else "GET",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def ollama_available(host: str = OLLAMA_HOST) -> bool:
    """True when the Ollama app/server is running on this machine."""
    try:
        _ollama_request(host, "/api/tags", timeout=1.5)
        return True
    except Exception:
        return False


class OllamaGenerator(Generator):
    """Talks to a local Ollama server (https://ollama.com). Install Ollama, then once:  ollama pull qwen3:4b-instruct

    num_ctx is raised to 8192 tokens (Ollama's default context is much smaller and would cut the notes off).
    Thinking is switched off; any reasoning a thinking model still prints is removed by the writer's filters."""

    name = "ollama"

    def __init__(self, model: str = OLLAMA_DEFAULT_MODEL, host: str = OLLAMA_HOST, num_ctx: int = 8192,
                 max_new_tokens: int = 64):
        self.model_id, self.host, self.num_ctx, self.max_new = model, host, num_ctx, max_new_tokens
        if not ollama_available(host):
            raise RuntimeError(f"Ollama is not running at {host}. Start the Ollama app (or run `ollama serve`).")
        tags = _ollama_request(host, "/api/tags", timeout=5).get("models", [])
        names = {m.get("name", "") for m in tags} | {m.get("model", "") for m in tags}
        if model not in names and f"{model}:latest" not in names:
            raise RuntimeError(f"Ollama model '{model}' is not downloaded yet. Run:  ollama pull {model}")
        self._think_flag = True      # newer Ollama accepts "think": false; older versions get "/no_think" instead
        self.can_write = True
        print(f"🦙 Using Ollama: {model} (context {num_ctx} tokens)", flush=True)
        if self.is_thinking_model(model, tags):
            print(f"⚠️  '{model}' is a thinking-only model: slow, and its reasoning can leak into the summary.\n"
                  f"   Better:  ollama pull {OLLAMA_DEFAULT_MODEL}   (then run without --ollama-model)", flush=True)

    @staticmethod
    def is_thinking_model(model: str, tags: list[dict]) -> bool:
        if "instruct" in model:
            return False
        if "thinking" in model:
            return True
        # bare qwen3:4b / qwen3:30b etc. share their digest with the -thinking-2507 tag
        digest = {m.get("name"): m.get("digest", "") for m in tags}.get(model, "")
        return model.startswith("qwen3:") and (digest.startswith("359d7dd4bcda") or model in ("qwen3:4b", "qwen3:30b"))

    def chat(self, system, user, max_new_tokens=512, temperature=0.0):
        import urllib.error
        payload = {"model": self.model_id, "stream": False,
                   "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                   "options": {"temperature": temperature, "num_ctx": self.num_ctx, "num_predict": max_new_tokens,
                               "repeat_penalty": 1.05}}
        if self._think_flag:
            payload["think"] = False
        try:
            out = _ollama_request(self.host, "/api/chat", payload)
        except urllib.error.HTTPError as e:
            if self._think_flag and e.code == 400:       # old Ollama: no "think" field
                self._think_flag = False
                payload.pop("think", None)
                payload["messages"][1]["content"] = user + "\n/no_think"
                out = _ollama_request(self.host, "/api/chat", payload)
            else:
                raise
        text = (out.get("message") or {}).get("content", "")
        if "</think>" in text:                            # reasoning without an opening tag: keep only the answer
            text = text.rsplit("</think>", 1)[1]
        return _THINK.sub("", text).replace("<think>", "").strip()

    def realize(self, sentences, context="", tier=1):
        res = []
        for s in sentences:
            try:
                out = self.chat("You rewrite sentences faithfully.",
                                f"Rewrite as one concise, factual summary sentence. Keep every name.\nSentence: {s}",
                                max_new_tokens=self.max_new)
                res.append(out.split("\n")[0].strip() or s)
            except Exception:
                res.append(s)
        return res