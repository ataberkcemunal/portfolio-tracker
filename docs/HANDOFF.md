# Geliştirme durumu · 19.12.2026

MIT lisanslı kaynak kod, sentetik örnek defter ve çevrimdışı HTML derlemesi içerir. Kurulum ve test adımları README içindedir. Yeni klonlarda yerel Git kancasını etkinleştirin. GitHub Actions dosya kurallarını ve geçmişteki olası anahtarları denetler. Hassas verileri göndermeden önce ayrıca elle kontrol edin.

Hesaplama motoru lib/engine.ts, kayıt kuralları lib/journal.ts ve lib/propose.ts içindedir. Değişikliklerde Supabase işlevlerini de sınayın. Örnek kurum koşulları ve sembol eşleştirmelerini kullanım öncesi doğrulayın.

Pozisyonlarda NAV etiketi artık “Son Fiyat”. Hesaplama aynı kaldı. Tip kontrolü, Next.js ve çevrimdışı HTML derlemeleri geçti. 161 test geçti, 2 test atlandı. Yeni etiket HTML paketinde doğrulandı. Tarayıcı kontrolü tekrarlanmadı. Gerçek yedek ve canlı piyasa testleri kapsam dışıdır. Web sürümü bağımsız Supabase kurulumu gerektirir. OAuth izinleri ve özel erişim doğrulanmadan üretim dağıtımı yapmayın.
