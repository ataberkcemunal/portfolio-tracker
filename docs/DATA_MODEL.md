# Veri modeli

Book v1 açılış satırlarını Excel sütun sırasıyla taşır. trades dizisinde sıra, tarih, saat, saat niteliği, kurum, piyasa, sembol, yön, para birimi, adet, fiyat, kayıtlı toplam, brüt, komisyon, stopaj, kesinti niteliği, net, kur, açıklama, kaynak URL, özgün adet, kapanış işareti ve varsa lot sırası vardır. Kaynak URL Notion kimliğini içerir.

events eklemeli hareket dizisidir. Manuel UUID veya dosya özeti ve sıra ile tekilleştirilir. Tutarlar metindir. Nakit, takas, borç, pozisyon ve dönem serileri replay ile yeniden hesaplanır. Arşivlenmiş ekstre kalemleri güncel borç sayılmaz.

## PostgreSQL

supabase/migrations/002_ledger.sql tek JSONB belgeyi ayrı tablolara taşır. Geçiş öncesi kayıtlar vault_app.legacy_journals ve legacy_audit tablolarında korunur.

| Grup | Tablolar |
|---|---|
| Defter | portfolios |
| Tanımlar | institutions, accounts, credit_cards, instruments, instrument_aliases |
| Açılış | opening_trades, opening_positions, opening_balances, opening_liabilities, opening_income, opening_card_items, opening_valuations |
| Mutabakat | reconciliation_issues, import_differences |
| Hareketler | movements |
| Fiyat arşivi | market_prices, fx_rates |
| Denetim | vault_app.revisions |

Uygulama sözleşmesi değişmedi. journals artık tablolardan Book v1 kuran bir görünümdür, yazma yalnız save_journal ile yapılır. Açılış bir kez yazılır, sonraki her sürüm yalnız yeni movements satırı ekler. save_journal işlemin sonunda defteri tablolardan yeniden kurar ve gelenle birebir karşılaştırır. Fark varsa bütün işlem geri alınır.

Tutarlar NUMERIC olarak en çok 16 tam ve 18 ondalık basamakla tutulur. Bilinmeyen stopaj, kur ve net tutar null kalır. Kesinleşmiş satırlarda UPDATE, DELETE ve TRUNCATE tetikleyiciyle reddedilir. revisions her sürümün hareket sayısını ve SHA-256 özetini tutar. Hareketler silinmediği için eski sürümler yeniden kurulabilir.

Pozisyon, lot, bakiye, kâr/zarar ve dönem serileri tabloya yazılmaz. Hepsi lib/engine.ts ile hesaplanır. Böylece iki ayrı hesap birbirinden sapamaz.

lib/journal.ts içindeki canonical, eksik ve boş alanları null yaparak satırları sabit genişliğe getirir. Book alanı eklerken canonical, build_book ve insert_opening birlikte değişmelidir. Unutulan alan kayıtta lossy hatası verir.

supabase/migrations/003_corrections.sql movements tablosuna corrects sütununu ve İptal türünü ekler. Bir hareket en çok bir kez iptal edilir ve en çok bir kez düzeltilir, sonraki düzeltme son kayda yapılır. Yeni hareketin tarihi, o anda geçerli olan hareketlerden eski olamaz.

supabase/migrations/011_proposals.sql sohbetten kayıt kapısını ekler. vault_app.proposals gönderilen isteği, denetim sonucunu ve durumunu tutar. prepare_entries isteği yazar ve journal işlevini çağırır. İşlev lib/propose.ts ile denetler, defteri değiştirmez. save_proposal önizlenen kaydı, sürüm değişmediyse ve 30 dakika geçmediyse save_journal ile aynı kayıpsızlık denetimi ve denetim iziyle ekler. Üç işlev de yalnız yönetici bağlantısına açıktır, site rolleri ve service_role çalıştıramaz.

supabase/migrations/013_live_quotes.sql public.live_quotes tablosunu ekler. Sembol başına tek satırda son anlık fiyat (price) ve anlık kur (rate) durur, daha yeni kayıt eskisinin üzerine yazılır, eskisi yenisinin yerine geçmez. Resmî arşive karışmaz, defter tablolarına dokunmaz. save_live yalnız sahip oturumuna açıktır, gelecek zamanlı satırı reddeder. read_live yalnız bugünün (İstanbul) kayıtlarını döndürür. Tabloya doğrudan yazma kapalıdır.

Eksikler: çift taraflı kayıtlar, temettü ve Drizzle şeması. Bunlar ilgili özelliklerle birlikte eklenecek.
