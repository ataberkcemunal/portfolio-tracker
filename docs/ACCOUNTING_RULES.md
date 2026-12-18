# Muhasebe

Kurum ve sembol birlikte pozisyon anahtarıdır. Kaynaktaki tarih ve güvenilir işlem sıra numarası kullanılır. Tarihsel defter yalnızca pozisyon ve işlem sonucunu üretir. Nakit ve borçların başlangıcı doğrulanmış değerlemedir. Yeni hareketler artan tarihle eklenir.

Alımın belgeli net maliyeti lota girer. Satışın kesintiler sonrası tutarından satılan adede düşen maliyet çıkarılır. Kapanışta maliyet tamamen giderilir, gerçekleşmiş sonuç korunur. Varsayılan hareketli ortalamadır. Belirli lot yönteminde geçmişte lot talimatı olmayan satışlar FIFO kullanır. Teyitli kapanış farkı ayrıca izlenir. Açığa satış kabul edilmez.

Kurum maliyeti açılış görünümünde korunur. Performans ekranı hesaplanmış maliyeti kullanır. Gerçekleşmiş ve açık sonuç aynı yöntemle toplanır. Tahmini vergi işaretlenir. Vergisi eksik satış öncesi sonuç ayrıca gösterilir. Karışık para birimli pozisyonlarda eksik kur varken TL toplamı üretilmez. USD nakit kur farkı işlem sonucu değildir.

Servet, menkul kıymet ve nakitten bilinen borçların düşülmesiyle hesaplanır. İkinci görünümde bilinen potansiyel stopaj da düşülür. Kart harcaması borç yaratır, ödeme borcu ve nakdi azaltır. Nakit avans anaparası tüketim değildir. Maaş planı, iade ve borç ödemesi işlem kârına girmez.

İptal edilen hareketin bakiye, gelir, gider ve sonuç etkisi kalmaz. Düzeltme, eski hareketin yerine kendi tarihiyle geçer. İkisi de defterin sonrasını baştan hesaplar. Sonraki bir kaydı geçersiz kılan iptal veya düzeltme reddedilir. Örneğin sonradan satılmış bir alım iptal edilemez, önce satış iptal edilir. Geçmişe dönük yeni hareket eklenemez, yalnız var olan hareket düzeltilebilir.

## Alım gücü ve takas

Aracı A TL hesabında alım gücü kayıtlı serbest bakiye ile takasta kalan satış tutarının toplamıdır. Alışın komisyon ve stopaj dahil maliyeti önce serbest bakiyeden, kalan kısmı takastan düşer. Diğer hesaplarda eski kural korunur. Transfer, harcama, döviz dönüşümü ve diğer çıkışlar takastaki parayı kullanamaz. Takas, yalnız kalan tutarı serbest bakiyeye aktarır; yeni gelir veya yatırım sonucu yaratmaz. Nema hesabı replay tarafından belirlenen gerçek serbest bakiye değişimlerini kullanır. Deftere işlenmemiş tahmini nema çekilebilir bakiye veya alım gücü sayılmaz.

## Günlük kâr/zarar ve getiri

Bir günün toplam sonucu, o güne kadar gerçekleşen sonuç ile açık pozisyonun değer ve kalan maliyet farkının toplamıdır. Elde tutulan dövizin kur farkı girer. Maaş, transfer ve borç girmez. Bir dönemin sonucu, dönem sonu ile dönemden önceki günün farkıdır.

Dövizle hisse ve kripto alım satımının TL bedeli, gerçekleşme saatinde bilinen en yakın piyasa kuruyla belirlenir. İstanbul saatine göre son 15 dakikadan daha eski veya gelecekteki fiyat alınmaz. Saat veya veri eksikse işlem gününe kadar yayımlanan son TCMB döviz alış kuru en fazla 10 gün geriden taşınır. Önizlemede seçilen kur kayıtta sabitlenir. Döviz Alım/Satım hareketinde gerçekleşen bedel ve komisyon kullanılır. Açık pozisyonlar son bilinen kurla değerlenir. Kuru olmayan varlık toplam dışında kalır ve ekranda adıyla belirtilir. Satış stopajı bilinmeyen varlık da toplama girmez, stopaj öncesi sonucu ayrı yazılır.

Genel bakıştaki günlük kâr/zarar bugünün sonucudur: Türkiye saatiyle dünkü kapanıştan şu ana kadar. Grafiğin 1G aralığıyla aynı hesaptır. Haftalık sonuç son 7 günün (1H), aylık sonuç son 30 günün (1A) sonucudur. Bütün aralıklar ilk günlerinden önceki günün kapanışından başlar, saatle kaymaz. Böylece günün sonucu haftanın, haftanınki ayın içinde kalır. Pozisyonlar tablosundaki Bugün sütunu da aynı hesaptır, satırlar ve grup toplamları günlük kâr/zararla toplanır. Bugün fiyatı gelmeyen varlığın satırında son seansın günü ve değişimi bilgi olarak yazılır, toplama girmez. Yeni fiyat veya hareket yoksa satırda çizgi gösterilir. Ölçülen sıfır değişim sayı olarak kalır. Genel bakışta günlük getiri dağılımı, varlık ayrıntısında Bugün kartı bulunur. Bugün ve son seans için listelerde yalnız sana düşen bölüm yazılır. Varlık ayrıntısında emanet payı da gösterilir. Bugün fiyatı gelmeyen varlık listede son seansıyla bilgi olarak kalır. Fiyatı 5 günden eski varlığın son seans değişimi yazılmaz. Bugün yapılan işlemin varlığı, bugün piyasa fiyatı yoksa bugünkü işlem fiyatıyla değerlenir. Ertesi gün o gün geçmiş günler gibi değerlenir. Performans sayfasındaki varlık tablosu ve varlık sayfasındaki aralık düğmeleri Genel bakışla aynı dönem hesabını kullanır; tablonun toplam satırı Genel bakıştaki sayılardır. Değerlemede önce son 5 gündeki piyasa fiyatı kullanılır. Yoksa son işlem fiyatı kullanılır, grafiğin ipucunda belirtilir ve günlük değişim "yaklaşık" yazılır. Grafik çizgisi kesilmez. Kaynağı olmayan varlıkta defterdeki elle girilmiş fiyat geçerlidir.

Getiri yüzdesi, dönem sonucunun yatırımda bağlı duran ortalama sermayeye oranıdır. Günün sermayesi, önceki günün değeri ile gün içi alım satımların ulaştığı en yüksek tutardır. Aynı parayla yapılan ardışık al sat bir kez sayılır. Bu oran TWR veya XIRR değildir. Açık pozisyonun yüzdesi kalan maliyetine göredir.

Açılış satışının stopajı veya tarihi sonradan öğrenilirse eski satır değiştirilmez, düzeltme kaydı eklenir. Aynı kural bütün açılış işlemlerinin tarih, adet, fiyat, komisyon ve açıklaması için geçerlidir. Net tutar brüt, komisyon ve stopajdan hesaplanır. Kurumun bildirdiği adetle uyuşmayan düzeltme reddedilir. Açılış bakiyeleri değişmez. Orandan bulunan stopaj kuruşa yuvarlanır ve Hesaplandı olarak işaretlenir.

Nema boşta duran paranın kazancıdır.  yatırım kâr/zararına girer, maaşa girmez. Hesaba geçtiği gün, dövizse o günün resmî kuruyla sayılır. Yüzdelerin bölündüğü yatırılmış sermayeyi değiştirmez. PPF karşılaştırmasında kendisiyle eşit sayılır, çünkü boştaki para iki durumda da nema kazanırdı. Açılış gününden önceki nema açılış bakiyesinde zaten vardır, yalnız gelir listesine yazılır. Açılış günü ve sonrasındaki nema seçilen hesabın bakiyesini artırır.

Hesaplanan nema: lib/engine.ts içindeki yields Aracı A koşullarını, accrue günlük getiriyi tutar. TL bakiyesi alt sınırın altındaysa getiri yoktur. Oran brüttür, TL'de stopaj düşülür. Bu formül gerçek ekstre tutarlarıyla bir kuruş farkla sınandı. Kesim saatinden sonra gelen para o gün sayılmaz, çıkan para sayılır. Saat, hareketin açıklamasının başındaki SS:DD yazımından okunur, yazılmamışsa kesimden önce kabul edilir. Takastaki para nemalanmaz. Hesaplanan tutar bakiyeye ve servete eklenir, deftere yazılmaz. Kaydedilen Nema o güne kadar hesaplananın yerine geçer. Dolar nemasında stopaj düşülmez.

## Emanet para

Emanet hareketi, borç anaparanın hangi varlıkta durduğunu gösterir ve bakiyeyi değiştirmez. Emanetin o günkü tutarı, anapara ile varlığın değerinden küçük olanıdır. Anaparayı aşan kâr kullanıcınındır, anaparanın altına inen zarar emanet sahibinindir: emanet o kadar azalır ve servetten düşmez. Kâr/zarar kullanıcıya düşen bölümdür, bu yüzden servetle tutarlıdır. Toplam zarar ve emanet sahibine düşen bölüm yalnız varlık ayrıntısında ayrıca yazılır. Değer anaparanın altındayken günün fiyat hareketi emanete gider. Aynı varlığa kullanıcının kendi parası da konduysa değer düşerken önce o bölüm azalır. Varlık satılınca gelen para, Borç iadesi yapılana kadar emanet sayılır. Para başka varlığa geçince yeni Emanet kaydı eklenir. Bağ yoksa borcun tamamı servetten düşülür.

## Toplam servet

Toplam servet = yatırımlar + nakit ve takas − emanet − borçlar. Açılıştan önceki günlerin nakdi,  açılış bakiyesinden kayıtlı alım satım, maaş ve nema geri alınarak hesaplanır. Döviz alımları kendi gününün kuruyla TL'den karşılanmış sayılır. Kaydı olmayan gider ve para girişleri o günlerde görünmez, ekranda belirtilir. Açılıştan sonrası doğrudan defterdendir.

## Kapalı piyasada verilen emir

ABD hisseleri Aracı A'ta New York saatiyle pazar 20.00'den cuma 20.00'ye kadar işlem görür. Bu saatlerin dışında kaydedilen dolar işlemi ilk açılışta gerçekleşmiş sayılır: kış saatinde pazartesi 04.00, yaz saatinde 03.00. Defterdeki emir tarihi ve saati değişmez, adet, kur ve günlük sonuç gerçekleşme anından başlar. Kural lib/engine.ts içindeki filled işlevindedir. Resmî tatiller tanınmaz.

## Gün içi servet

1G ve 1H grafikleri 15 dakikalık fiyatlarla çizilir. 1G bugünün, 1H 7 gün öncesinin gece yarısından başlar.  kayan 24 saat bırakıldı. Aralıkta elde tutulan bir hissenin veya kriptonun 15 dakikalık fiyatı yoksa grafik gün gün kalır. 1A ve daha uzun aralıklar her zaman gün gündür. Her anın değeri, gün sonu değerine o anki adet ve fiyat farkı eklenerek bulunur. Saati bilinmeyen işlemin olduğu günde ve emanet taşıyan varlıkta gün sonu değeri kullanılır. Fon ve BIST günde bir değişir. Resmî kuru olmayan yakın gün, örneğin hafta sonu, o günün son anlık kuruyla kapanır. Gün boyunca elde duran döviz anlık kurla oynar, gün içinde gelen veya giden döviz o günün gün içi hareketine katılmaz.

## Nakit dövizin kur farkı

Kuruş farkı, hesap para biriminde tam 0,01 artış veya azalıştır. Gerekçesi zorunludur. Her hesap ve İstanbul takvim gününde yalnız bir etkin kayda izin verilir. Serbest bakiye ve servet işarete göre değişir. Takas, maliyet, komisyon, harcama, maaş veya nema kaydı oluşturulmaz. Döviz farkı o günün değerleme kuruyla nakit akışına girer. Mutabakat tutarı yatırım getirisi sayılmaz. Sonraki günlerde tutulan döviz olağan kur değişimlerine tabidir.

Hisse alım ve satımları sabitlenen işlem kuruyla çevrilir. Sonraki piyasa hareketleri gerçekleşmiş sonucu değiştirmez. İşlem kuru ile günün değerleme kuru arasındaki fark nakit döviz sonucuna yansır.

Nakit döviz yatırım sayılır ve pozisyonlarda kendi satırında görünür. Satıştan gelen döviz işlem kuruyla, doğrudan alınan döviz komisyon dahil bedeliyle maliyete girer, giden döviz ortalama maliyetle çıkar. Yüzde hesabında hisse satışından dövize, dövizden hisseye geçen aynı para iki kez sermaye sayılmaz. Servetin dağılımında döviz ile TL nakit ayrıdır.

Önceki günden elde kalan dövizin kur değişimi Hesaplar sayfasında ayrı gösterilir. Döviz kur farkı servete ve yatırım kâr/zararına bir kez yansır.

## Döviz tutarının altındaki TL karşılığı

Eldeki döviz güncel kurla, geçmiş hisse ve kripto işlemleri sabitlenen kurla, gelir kendi gününün resmî kuruyla çevrilir. Satışın TL sonucunda maliyet alış gününün, gelir satış gününün kuruyla hesaplanır. Bu yüzden dolar sonucu ile TL sonucu farklı işaret taşıyabilir. O günün kuru yoksa karşılık yazılmaz.

## Para piyasası fonuyla karşılaştırma

Her alışta aynı tutarla seçilen fon alınmış, her satışta fonun aynı oranı satılmış sayılır. Döviz de bir varlık gibi karşılaştırılır. Fonun kazancından %17,5 stopaj düşülür, zararından düşülmez. Elde duran fonların kendi kârı stopaj öncesi olduğundan onların karşısında satılmamış bölüm de stopaj öncesidir. Ölçüt, defterdeki ilk işlemden beri fiyatı bilinen fonlardan seçilir. Fiyat yoksa karşılaştırma yazılmaz. Karşılaştırma bilgi içindir, kâr/zarar hesabını değiştirmez. PPF yüzdesi, yatırımın kendi yüzdesiyle aynı ortalama sermayeye bölünür.

## Harcamalar

İşlem tarihi alışveriş günüdür. Vade ve taksit kesim tarihi ayrıca gösterilir. Gün bilgisi bulunmayan eski özete tarih atanmaz. Aynı ayı kapsayan birden çok kart ekstresi birlikte eklenir ve aynı `replaces` değerini kullanır. Özet bir kez dışarıda bırakılır. Son ekstre kesim tarihine göre belirlenir.

Görünür toplam ve kategori ile ödeme kaynağı sıralaması seçili aylar, kategoriler ve aramadan sonra kalan net tutarlara dayanır. Sayılmayan kayıt listede kalsa da toplama girmez. Eksik kur varsa toplam bilinmiyor olarak gösterilir. Kart kimlikleri değişmez.

### Fiziksel nakit

Harcama kaynağı Nakit ise tutar pozitif TL ve kategori mevcut listeden olmalıdır. Cüzdan değerleme kapsamı dışındadır. Defterde `account` alanı bu kaynak için ayrılmıştır. PostgreSQL’de `account_id` yalnız bu harcamada ve ona bağlı iptalde NULL olabilir. Tanınmayan hesap reddedilir. Mevcut kayıtların kaynağı değişmez.

Nakit, her iki ay görünümünde işlem tarihinde bir kez sayılır. Son hareket tarihi sınırını ilerletmez, geçmiş günlerde de kabul edilir. Gelecek tarih yasaktır. Bakiyeler, takas, nema, günlük değerlemeler, net servet, yatırım akışları ve kâr/zarar aynı kalır. Düzeltmede yalnız son geçerli sürüm sayılır. Kaynak değişimi eski hareketin etkisini kaldırıp yeni kaynağın kurallarını uygular.

Ödeme ayında kart satırları ekstrenin son ödeme tarihine, İşlem ayında alışveriş tarihine göre gruplanır. Taksitlerin işlem görünümünde ekstre dönemi korunur. Nakit kendi tarihindedir. Ekstreyle eşleşmeyen kart harcaması ödeme ayında ayrı bekler. Gün bilgisi eksikse eşit gün karşılaştırması yapılmaz. Kart borcunun ödenmesi ve nakit avans anaparası harcama değildir. İade ve indirim eksi tutarla sayılır. Ortalamaya yalnız kaydı olan bitmiş aylar girer.  kart ekstresi serveti değiştirmez, para yalnız kart borcu ödendiğinde hesaptan düşer.

### Açılıştan önceki harcama

Açılış gününden önceki tarihli Harcama,  girilebilir. Ayrı tür yoktur, kayıt normal Harcama'dır. Para açılış bakiyesinden zaten düşmüş olduğu için yalnız Harcamalar sayfasına, kendi ayının toplamına ve kategorisine girer. Hesap bakiyesini, takastaki parayı, toplam serveti, servet geçmişini, nemayı ve yatırım kâr/zararını değiştirmez. Bakiye yeterliliği denetlenmez. Nema ve Emanet gibi tarih sırası kuralının dışındadır. Açılış günü ve sonrasındaki banka hesabından yapılan harcama eskisi gibi seçilen hesaptan düşer ve tarih sırasına uyar. Kural lib/engine.ts içindeki backdated ve past işlevlerindedir, veritabanı tarafı supabase/migrations/012_backdated_spending.sql içindedir.

### Ekstreler ve düzenlemeler

Ekstre borcu servetten düşülmez. Para, Kart ödemesi kaydedildiği gün seçilen hesaptan düşer ve ödeme harcama sayılmaz. Defterde kart borcu yazılıysa ödeme önce onu kapatır, borç sıfırın altına inmez. Harcama düzenlemesi yalnız Harcamalar sayfasını etkiler: defteri, nakdi ve ekstre borcunu değiştirmez. İlk kayıt ve önceki düzenlemeler silinmez.

## Yabancı hisse görünümü

USD işlemleri kendi para biriminde aynı maliyet yöntemiyle hesaplanır. Geçmiş TL tutarlarında kayıtlı veya işlem tarihindeki kur, açık pozisyonda son kullanılabilir kur geçerlidir. Günlük USD getirisi son kurla TL’ye çevrilir. TL getirisiyle arasındaki fark nakit döviz getirisiyle birlikte kur etkisine girer. Toplam fiyat etkisinde gerçekleşen kazanç satış kuruyla, açık kazanç son kurla çevrilir. Karma para birimi veya emanet kesintisi nedeniyle güvenilir USD sonucu üretilemediğinde TL hesabı korunur.
