import urllib.parse
import urllib.request

p = urllib.parse.quote(
    "luxury abstract emblem, a compass rose of thin gold rays, metallic gold foil on deep black background",
    safe="",
)
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
base = f"https://image.pollinations.ai/prompt/{p}?width=512&height=288&seed=902&nologo=true"

variants = {
    "A no-UA  flux ": (base + "&model=flux", {}),
    "B UA     flux ": (base + "&model=flux", {"User-Agent": UA}),
    "C UA   nomodel": (base, {"User-Agent": UA}),
    "D UA     turbo": (base + "&model=turbo", {"User-Agent": UA}),
}

for name, (url, headers) in variants.items():
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=150) as r:
            body = r.read()
        print(f"{name} -> {r.status} {r.headers.get('Content-Type')} {len(body)}o magic={body[:3].hex()}", flush=True)
    except Exception as exc:
        print(f"{name} -> ERR {exc}", flush=True)
