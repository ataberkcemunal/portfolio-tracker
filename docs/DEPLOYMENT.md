# Özel yayın

1. Boş bir Supabase projesinde yeni kayıtları kapatın. Tek doğrulanmış sahibi oluşturun. Sahip UUID değerini OWNER_ID olarak ayarlayın. OAuth istemci tanımları ve yazma izinleri bağımsızdır.
2. supabase/migrations/001_journal.sql dosyasını test ortamında uygulayın. En az 32 bayt rastgele PORTFOLIO_GATE üretin. Yalnız SHA-256 özetini ve sahip UUID değerini yönetici bağlantısından parametreli olarak kaydedin.

```sql
insert into vault_app.owner(uid,gate_hash) values ($1::uuid,decode($2,'hex'));
```

   Ardından supabase/migrations/002_ledger.sql dosyasını uygulayın. Hareketsiz açılış defterini yeni tablolara taşır, eski kaydı vault_app.legacy_journals ve legacy_audit içinde saklar. Yeni hareket bulursa kendini durdurur. Sonra supabase/migrations/003_corrections.sql dosyasını uygulayın, var olan satırlar değişmez. Ardından supabase/migrations/004_prices.sql, 005_opening_corrections.sql, 006_trade_corrections.sql ve 007_interest.sql dosyalarını sırayla uygulayın. Ardından kalan tüm geçişleri dosya adına göre sırayla uygulayın. Sonunda supabase/checks.sql çalıştırıp dosyadaki beklenen değerlerle karşılaştırın.

3. .env.example içindeki değişkenleri Vercel proje ayarlarında tanımlayın. SUPABASE_URL proje kökü, APP_ORIGIN son eğik çizgisiz özel HTTPS köküdür. Gizli anahtarlar istemciye çıkmamalıdır. Supabase publishable anahtarı ve sahip oturumu kullanılır. Ayrıcalıklı service-role gerekmez.
4. Bağımlılıkları güvenilir ortamda çözün, sürüm kilidini oluşturun, test ve üretim derlemesi yapın. Vercel’de otomatik üretim yayını açmadan korumalı önizleme hazırlayın. Sahip oturumu olmadan web verileri, REST, özel bucket ve MCP yollarını, yanlış kullanıcıyı, yanlış origin değerini ve çakışan sürümleri sınayın. Merkezi hız sınırlama ve CSP nonce desteğini tamamlayın. Oturumun yenilenmesini ve çıkış sonrası erişimin kesilmesini kontrol edin.
5. Yalnız doğrulanmış ortamda ilk JSON önizlemesini kontrol ederek yükleyin. JSON yedeğini ayrı şifreli depoda tutun. Boş test projesine geri yükleyip başlangıç tutarlarını, kayıt sayılarını ve revizyon geçmişini denetleyin. Aynı veritabanındaki audit bağımsız yedek değildir.
6. Özel erişim, veritabanı, yedek ve uçtan uca testleri geçmeden üretime çıkmayın. Kaynak ekstre yükleme ekranı henüz bağlı değildir.

Vercel API ile dağıtımda hedefi açıkça staging seçin. scripts/guard.mjs, Vercel ortamında yalnız VERCEL_ENV=preview değerine izin verir. Derleme komutu olarak node scripts/guard.mjs && npm run build kullanın. Koruma kaldırılmadan önce gerçek kullanıcı, yetkisiz erişim ve geri yükleme kontrolleri tamamlanmalıdır.

Sunucu fonksiyonları vercel.json ile dub1 bölgesinde, Supabase ile aynı yerde (eu-west-1, İrlanda) çalışır. Supabase taşınırsa bölge birlikte değiştirilmelidir.
