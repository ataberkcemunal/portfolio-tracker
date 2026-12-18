"""Offline statement review. Never writes to the ledger or stores raw card identifiers."""
import argparse, csv, hashlib, json, os, re, subprocess
from pathlib import Path
from decimal import Decimal
os.umask(0o077)
ap=argparse.ArgumentParser()
ap.add_argument('file',type=Path)
ap.add_argument('--ocr',action='store_true')
args=ap.parse_args()
path=args.file
ext=path.suffix.lower()
assert path.stat().st_size<25000000
fingerprint=hashlib.sha256(path.read_bytes()).hexdigest()
folder=Path('private/review')
folder.mkdir(parents=True,exist_ok=True)
out=folder/(fingerprint+'.json')
if out.exists():raise SystemExit('Belge zaten incelendi')
def ocr(data):
    return subprocess.run(['tesseract','stdin','stdout','-l','tur+eng'],input=data,stdout=subprocess.PIPE,check=True,timeout=90).stdout.decode()
def lines():
    if ext=='.pdf':
        import pdfplumber
        with pdfplumber.open(path) as doc:
            for page in doc.pages:
                text=page.extract_text() or ''
                if not text.strip():
                    if not args.ocr: raise ValueError('Görüntü sayfası için --ocr gerekli')
                    import io
                    image=io.BytesIO()
                    page.to_image(resolution=180).original.save(image,format='PNG')
                    text=ocr(image.getvalue())
                yield from text.splitlines()
    elif ext in ('.jpg','.png','.jpeg','.webp') and args.ocr:
        yield from ocr(path.read_bytes()).splitlines()
    elif ext=='.xlsx':
        import openpyxl
        for sheet in openpyxl.load_workbook(path,read_only=True,data_only=True):
            for r in sheet.values:yield ' '.join(str(x) for x in r if x is not None)
    elif ext=='.csv':
        with path.open(encoding='utf-8-sig') as f:
            for line in f:yield line.strip().replace(';',' ')
    else:raise ValueError('Format veya OCR seçimi geçersiz')
items=[]
providers=set()
for index,line in enumerate(lines()):
    for name in ['Banka A','Banka B','Aracı A','KartA','KartB']:
        if name.casefold() in line.casefold():providers.add(name)
    if re.search(r'cvv|cvc|parola|şifre|güvenlik kodu',line,re.I):continue
    safe=re.sub(r'(?:[\d*Xx][- ]?){10,19}', '[…]',line)
    date=re.search(r'\b(\d{2}[./-]\d{2}[./-]\d{4}|\d{4}-\d{2}-\d{2})\b',safe)
    if not date:continue
    text=safe[date.end():].strip()
    nums=re.findall(r'(?<!\d)[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?!\d)|(?<!\d)[+-]?\d+\.\d{2}(?!\d)',text)
    amount=None
    if len(nums)==1:
        v=nums[0]
        amount=str(Decimal(v.replace('.','').replace(',','.') if ',' in v else v))
    items.append(dict(line=index+1,date=date[0],amount_candidate=amount,currencies=re.findall(r'USD|TRY|EUR|GBP|USDT|TL|₺|\$',text),review=True))
with out.open('x') as f:json.dump(dict(source=fingerprint,institutions=sorted(providers),rows=items),f,ensure_ascii=False,indent=2)
print(out,len(items),'aday • deftere yazılmadı')
