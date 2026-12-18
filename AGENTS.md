# Portföyüm geliştirme kuralları

- `Harcama` için `account: "Nakit"` yalnız TL harcama istatistiğidir. Hesap oluşturmayın. Bu kaynak ve iptali dışında hesap bağı zorunludur. Tarih sırasını, değerleme gününü, serveti ve getiriyi değiştirmediğini sınayın.
- Motor veya öneri kodu değiştiğinde Supabase journal işlevini de güncelleyin. Yeni biçimde kayıt almadan önce migration, kayıt kapısı ve site uyumunu doğrulayın.

- Türkçe kullanıcı arayüzünü ve Europe/Istanbul tarihlerini koruyun.
- private, yedek, ekstre, anahtar, kimlik ve gerçek işlem değerlerini Git'e veya testlere almayın. Sentetik testler kullanın.
- Tüm parasal işlemler lib/engine.ts içinde Decimal ile yapılır. Tutarları ondalık metin olarak taşıyın. Eksik veriyi sıfıra çevirmeyin.
- Maaş, transfer, borç, masraf iadesi, kart ödemesi ve takas yatırım getirisi değildir. Açılış değerlerini geçmiş hareketlere tekrar eklemeyin.
- Güncel pozisyon maliyeti ve kapanmış işlem performansı ayrıdır. Kayıtları geriye dönük sessiz değiştirmeyin.
- Önizleme, yetki, sürüm denetimi ve denetim izi olmadan yazma eklemeyin. Gerçek alım satım ve banka emri yoktur.
- pnpm check ve pnpm test çalıştırın. Değişiklikleri docs/HANDOFF.md ve CHANGELOG.md içinde açıklayın. Özel erişim gerçek ortamda doğrulanmadan üretime çıkmayın.
- Kayıt akışı için docs/ASSISTANT.md dosyasını okuyun. Katkılarda yalnız sentetik örnekler kullanın. Git kancasını README üzerinden etkinleştirin.
