# Piyasa verisi

GET /api/book arşivdeki son fiyatları ve bugün son görülen anlık fiyat ve kurları (read_live) defterle birlikte döndürür. lib/opening.ts, gerekli fiyat ve kurlar son 30 saniye içindeyse veya izlenecek açık piyasa yoksa beklemez. Diğer durumlarda ilk fiyat isteği bitene kadar en çok iki saniye bekler. Oturum ve defter okuma süresi buna dahil değildir. BIST için İstanbul saatiyle hafta içi 10.00–18.10 aralığı, ABD için usSession kullanılır. Tatil ve yarım gün takvimi yoktur. Kripto ve USD (hafta sonunda USDT/TL) sürekli izlenir. TEFAS açılışı bekletmez.

Kontrol saati son başarılı sorgunundur. Fiyatın kendi tarih ve saati varlık satırındadır. Bağlantı hatasında Son kayıt görünür, 60 saniyede yanıt vermeyen istek sonlandırılır. Ekran açıkken POST /api/prices kendiliğinden çağrılır, gizli sekmede durur. tick turu 30 saniyede bir açık pozisyonların anlık fiyatını sorar ve arşivi taşımaz. quick turu açılışta ve beş dakikada bir arşivi tazeler, full turu açılıştan sonraki ilk turda ve on dakikada bir bütün kaynakları sorar. Her turdan sonra değişen anlık fiyat ve kur, yanıt gönderildikten sonra save_live ile public.live_quotes tablosuna yazılır. lib/market.ts eksik günleri kaynaklardan alır, save_prices ile arşive ekler. Defter kaydı değişmez. Güncel değerleme lib/engine.ts içindeki valuation() ile ayrıca hesaplanır. Yeni fiyatın potansiyel stopajı bilinmediği için yalnız borçlar düşülür. Çevrimdışı dosya ağ kullanmaz.

| Varlık | Kaynak | Nitelik |
|---|---|---|
| TEFAS fonu | fonfiyat.com.tr | NAV, iş günlerinde günde bir |
| BIST payı ve BYF | Borsa İstanbul günlük bülteni; seans içinde Yahoo Finance | Gün sonu kapanışı; seansta gecikmeli |
| Kripto/TRY | BtcTurk | Anlık, geçmiş için UTC günlük kapanış |
| ABD hissesi | Finnhub, FINNHUB_KEY gerekir | Seansta anlık, sonra kapanış |
| USD, EUR, GBP | TCMB gösterge, döviz alış | Resmî günlük |

Kurallar:

- Her fiyat kaynak, tarih, para birimi ve nitelik taşır. Anlık fiyat arşivlenmez. Yalnız sembol başına son anlık fiyat ve kur public.live_quotes içinde tutulur, sayfa açılışında bugünün kaydı ilk görüntü olarak kullanılır.
- Kapanış, NAV ve kur beş günden, anlık fiyat on beş dakikadan eskiyse "Eski" görünür.
- Önceki fiyata göre %25'i aşan değişim kullanılmaz ve uyarı verir. Bölünme gibi gerçek bir değişim kodda elle ele alınmalıdır, aksi halde o varlığın arşivi durur.
- Kapanmış fon, BIST ve kripto pozisyonlarının fiyatı ilk işlemden son işleme kadar bir kez alınır. TCMB kuru ilk dövizli işleme kadar geriye tamamlanır, bir yenilemede en çok 30 iş günü alınır.
- 404 tatil sayılır. Başka hata o kaynağı durdurur, boşluk bırakılmaz. Bir yenilemede en çok 12 iş günü tamamlanır.
- Pazarı bilinmeyen yeni sembol, işlem fiyatı kaynağın aynı veya sonraki iş günü fiyatıyla tutarsa tanınır. Tutmazsa fiyat bağlanmaz. USD ile alınan sembol ABD hissesi sayılır.
- Finnhub ücretsiz planında geçmiş alınmaz. Her yanıt önceki iş gününün kapanışını da taşır, arşive o da yazılır. Site birkaç gün açılmazsa aradaki günler eksik kalır.
- BIST payı seans içinde Yahoo Finance grafik yanıtından (SEMBOL.IS) gecikmeli fiyat alır. Resmî API değildir, arşive yazılmaz, yalnız bugünün işlemi alınır, önceki kapanıştan %25 sapan fiyat atılır. Yanıt bir dakika saklanır (lib/market.ts bistLive). Kapanış yine bültenden gelir. 15 dakikalık BIST geçmişi alınmaz. Anlık TEFAS fiyatı yoktur. BYF günde bir bülten kapanışıyla, fon günde bir fon fiyatıyla, döviz günde bir TCMB kuruyla yenilenir.
- Arşiv JSON yedeğine girmez. Geçmiş, ABD dışında kaynaklardan yeniden alınabilir.

Denetim: LIVE=private/portfolio.json pnpm vitest run tests/market.test.ts gerçek kaynakları dener, deftere yazmaz. Ekran için pnpm build ardından node tests/prices.mjs çalıştırın.

## Veri kaynaklarını doğrulama

Sembolleri test ederken sentetik kayıtlar ve taklit sağlayıcı yanıtları kullanın. Örneğin XYZ/TRY için fiyatın para birimini ve zaman damgasını denetleyin. Canlı istekler izlenen sembolleri sağlayıcıya iletebilir. Sağlayıcının erişim, kota ve yeniden dağıtım koşullarını kullanımdan önce inceleyin.

## Site kapalıyken çalışan görev

supabase/functions/prices, lib/market.ts içindeki refresh işlevini zamanlanmış olarak çalıştırır. Veritabanındaki pg_cron beş dakikada bir çağırır, saat başındaki tur günlük kaynakları da sorar. Görevin anahtarı veritabanında üretilir ve Supabase Vault içinde durur, özeti vault_app.price_job tablosundadır. Görev defteri okur, yalnız fiyat tablolarına yazar. 20261215215322_job_live_quotes.sql sonrasında arşivden ayrı bir job_save çağrısı, refresh sonucundaki zaman damgalı fiyatları live_quotes içinde saklar. Yeni sağlayıcı çağrısı yapmaz. Anlık kurlar hâlâ yalnız site açıkken alınır. Önbellek yazımı başarısız olursa arşiv korunur ve işlev problems içinde bildirir. Kurulum supabase/schedule.sql dosyasındadır.

Paket şu komutla üretilir: esbuild supabase/functions/prices/index.ts --bundle --platform=node --format=esm "--external:node:*" --outfile=index.js

## 15 dakikalık fiyatlar

market_bars, ABD hisseleri için Alpaca'dan ve kripto için BtcTurk'ten 15 dakikalık fiyat tutar. Alpaca ücretsiz planında normal, açılış öncesi ve kapanış sonrası seanslar sip, gece piyasası boats kaynağından 15 dakika gecikmeyle gelir. Anlık fiyat gecede overnight kaynağının alış satış ortası, diğer saatlerde Finnhub ve Alpaca'daki en yeni işlemdir. ALPACA_KEY ve ALPACA_SECRET hem Vercel'de hem Supabase işlev ayarlarında tanımlanır. Tanımlı değilse ABD hissesi yalnız Finnhub'ın normal seans fiyatıyla izlenir.

Gün değeri Türkiye saatiyle 00:00'da kapanır ve o günün son dilimidir. Son 40 günün bütün dilimleri, daha eski günlerin yalnız sonuncusu ekrana gönderilir. Aynı kodlu başka şirkete karşı ilk dilim, işlem fiyatı veya arşivdeki ilk fiyatla karşılaştırılır.

## Anlık döviz kuru

USD, EUR ve GBP için site açıkken Yahoo Finance grafik adresi sorulur, yanıt sunucuda 10 saniye, geçmişi 5 dakika saklanır. Adres resmî olarak desteklenmez ve robots.txt otomatik taramaya kapalıdır. Kayıt kapısı da ilgili döviz çifti için işlem önizlemesinde bu kaynağı sorgular. Sağlayıcı hatası kapının önizlemesinde gösterilir.

Döviz piyasası New York saatiyle cuma 17.00 ile pazar 17.00 arasında kapalıdır. Bu aralıkta Yahoo fiyatı alınmaz, dolar için BtcTurk USDT/TL kullanılır, euro ve sterlinde cuma kapanışı kalır. USDT cuma kapanışından %3'ten fazla ayrılırsa kullanılmaz.

Bugünkü değerlemede son ham piyasa kuru kullanılır. Geçmiş grafiğin dilimleri TCMB düzeyine getirilirken 15.30 fiyat oranlarının ortancası kullanılır. İşlem kuruna bu düzeltme uygulanmaz. Bir aylık ham geçmişin kapanmış 15 dakikalık dilimleri işlem saatiyle eşleştirilir. Kayıt anında seçilen kur ve kaynak zamanı public.trade_rates içinde sabit kalır. Son anlık fiyatlar live_quotes içindedir.

Defterde işlem görmüş fonların fiyatı satıldıktan sonra da izlenir ve geçmişi defterin ilk işleminden önce başlar. PPF karşılaştırması bu fiyatları kullanır.

## Ücretsiz plan için istek bütçesi

30 günde beş dakikalık görev 8.640 çağrı yapar. Sürekli görünür tek sekme 30 saniyelik aralıkla 86.400 fiyat sorgusu gönderir. Açılışlar, sekmeye dönüş ve elle yenilemeler buna eklenir. Görev her seferinde defter ve arşivi okuduğu için sıklığı artırmadan önce gerçek aktarımı ve arşiv büyümesini izleyin. Ham JSON boyutu faturalandırılan aktarımı göstermez.

- [Supabase Free](https://supabase.com/pricing) kapsamında 5 GB çıkış, 500 MB veritabanı ve 500 bin Edge Function çağrısı bulunur. [Vercel Hobby](https://vercel.com/docs/plans/hobby) bir milyon işlev çağrısı sunar. [Vercel Cron](https://vercel.com/docs/cron-jobs/usage-and-pricing) Hobby planında günde bir çalışabilir.
- [Finnhub](https://finnhub.io/pricing) ücretsiz planda dakikada 60 çağrı, [Alpaca Basic](https://docs.alpaca.markets/us/v1.1/docs/about-market-data-api) tarihsel veri için dakikada 200 çağrı, [BtcTurk](https://docs.btcturk.com/docs/private-endpoints/rate-limits/) ticker için IP başına 60 saniyede 600 çağrı belirtir. Sembol sayısı ve eşzamanlı sekmeler istek sayısını artırır. Hesap genelinde kota sayacı yoktur.
- [Fonfiyat](https://fonfiyat.com.tr/api) istek sınırı belirtmez ve yanıtları bir saat saklar. [Yahoo koşulları](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html) otomatik toplama için önceden izin ister. Mevcut BIST ve kur uçları için izin veya sayısal kota doğrulanmadı. TCMB XML ve BIST bülteni için de sayısal kota doğrulanmadı.
