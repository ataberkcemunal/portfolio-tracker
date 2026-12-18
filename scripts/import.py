"""Read a local master workbook. Never overwrite an existing journal."""
import json, sys, hashlib, os
from decimal import Decimal as D
from pathlib import Path
from openpyxl import load_workbook

os.umask(0o077)
source=Path(sys.argv[1])
digest=hashlib.sha256(source.read_bytes()).hexdigest()
book=load_workbook(source,data_only=True)
def val(x):
    return format(D(str(x)), 'f') if type(x) in (int,float) else x
def sheet(name):
    return [[val(c) for c in row] for row in list(book[name].values)[1:] if row[0] is not None]
trades=sheet('İşlem Defteri')
marks=sheet('Güncel Varlıklar')
cash=sheet('Nakit ve Takas')
debt=sheet('Borçlar')
history=sheet('Servet Geçmişi')
check=sheet('Mutabakat')
assets=sum(D(r[8]) for r in marks)+sum(D(r[6]) for r in cash)
owed=sum(D(r[5]) for r in debt)
tax=sum(D(r[9]) for r in marks if r[9])
if [assets,owed,tax,assets-owed,assets-owed-tax]!=[D(history[-1][i]) for i in [1,2,4,5,6]]:
    raise ValueError('Servet mutabakatı başarısız')
if len(set(t[19] for t in trades))!=len(trades): raise ValueError('Tekrarlanan kaynak')
for t in trades:
    if D(t[20])!=D(t[9]): print('Hassasiyet',t[0],t[20],t[9])
    t[9]=t[20]
for s in check:
    tx=[t for t in trades if t[6]==s[0]]
    q=sum(D(t[9])*(1 if t[7]=='Alış' else -1) for t in tx)
    if abs(q-D(s[3]))>D('1e-12') or len(tx)!=int(s[6]): raise ValueError((s[0],q,s[3]))
    if s[7]=='Kapalı' and q and abs(q)<D('0.00001'): tx[-1].append('close')
report=[]
if len(sys.argv)>2 and sys.argv[2]!='--write':
    notion=json.loads(Path(sys.argv[2]).read_text(),parse_float=D)
    for rows,(name,col) in zip(notion,[('İşlem Defteri',19),('Güncel Varlıklar',15),('Nakit ve Takas',9),('Borçlar',9),('Gelir Gider ve Akışlar',10),('Aylık Performans',18),('Yıllık Performans',11),('Kredi Kartı Harcamaları',8),('Servet Geçmişi',11)]):
        idx={r['url']:r for r in rows}
        data=sheet(name)
        if set(idx)!={r[col] for r in data}:report.append([name,'Kayıt ID farkı'])
        for row in data:
            n=idx.get(row[col],{})
            fields={0:'Sıra',1:'date:Tarih:start',4:'Kurum',6:'Sembol',7:'Yön',8:'Para Birimi',9:'Adet',10:'Birim Fiyat',11:'Kayıtlı Toplam',12:'Brüt İşlem Tutarı',13:'Komisyon',14:'Stopaj'} if col==19 else {0:'Harcama',2:'Kategori',3:'Toplam (TL)'} if col==8 else {}
            fields.update({
              'Güncel Varlıklar':{1:'Kurum',2:'Para Birimi',3:'Adet',5:'Birim Maliyet',7:'Maliyet TL',8:'Brüt Değer TL',9:'Stopaj TL',11:'Kâr Zarar TL'},
              'Nakit ve Takas':{1:'Kurum',2:'Para Birimi',3:'Nakit',4:'Takas Bekleyen',5:'TL Kuru'},
              'Borçlar':{1:'Kişi',2:'Para Birimi',3:'İade Edilecek Anapara',4:'İade Edilen'},
              'Gelir Gider ve Akışlar':{2:'Tür',3:'Durum',4:'Kurum',5:'Para Birimi',6:'Tutar',7:'TL Kuru'},
              'Aylık Performans':{2:'date:Tarih Aralığı:start',3:'date:Tarih Aralığı:end'},
              'Yıllık Performans':{2:'date:Kapsam:start',3:'date:Kapsam:end'},
              'Servet Geçmişi':{0:'date:Tarih:start',1:'Toplam Varlık TL',2:'Emanet Borç TL',4:'Potansiyel Stopaj TL'}
            }.get(name,{}))
            for i,k in fields.items():
                a,b=row[i],n.get(k)
                if a==b or (isinstance(b,(D,int)) and a!=None and D(a)==b): continue
                report.append([name,row[0],k,a,str(b)])
        print(name,len(data),len(rows))
if len(sys.argv)>3 and sys.argv[3]!='--write':
    raw=Path(sys.argv[3]).read_text().split('\nİşlem Defteri\n')[1].split('\nGüncel Varlıklar')[0].strip('\n').splitlines()[1:]
    for t,r in zip(trades,raw):
        c=r.split('\t')[1:]
        for i in [0,1,4,6,7,8,10,11,12,13,14,16,19,20]:
            if (t[i] or '')==c[i]:continue
            if i in [0,10,11,12,13,14,16,20] and c[i] and t[i] and D(t[i])==D(c[i].replace(',','')):continue
            report.append(['Ek',t[0],i,t[i],c[i]])
    if len(raw)!=len(trades):raise ValueError('Ek işlem sayısı uyuşmuyor')
    print('Ek',len(raw))
print(assets,owed,tax,assets-owed-tax,len(report),report[:15])
out=dict(version=1,source=digest,trades=trades,marks=marks,cash=cash,debt=debt,flows=sheet('Gelir Gider ve Akışlar'),cards=sheet('Kredi Kartı Harcamaları'),history=history,issues=sheet('Eksikler ve Kontroller'),diff=report,events=[])
if '--write' in sys.argv:
    Path('private').mkdir(mode=0o700,exist_ok=True)
    with open('private/portfolio.json','x') as f:json.dump(out,f,ensure_ascii=False)
