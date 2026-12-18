# MCP bağlantısı

Depo, hazır bir OAuth sunucusu içermez. app/mcp/route.ts stateless Streamable HTTP POST ile JSON yanıtları, 14 okuma aracı, preview_transaction ve add_transaction sunar. Kayda gerçek para hareketi eşlik etmez. Yazma önce beş dakikalık imzalı önizleme gerektirir. İkinci çağrıda aynı UUID, alanlar, expires ve confirmation ile approved true gerekir. İstemcide insan onayını ayrıca zorunlu kılın. Modelin tek başına onay alanı göndermesi insan onayının kanıtı değildir.

1. Supabase OAuth sunucusunu, izin ekranını ve istemci kayıtlarını hazırlayın. MCP_RESOURCE tam HTTPS adresinin /mcp yoludur. MCP_CLIENT_IDS virgülle ayrılır. MCP_CONFIRM_SECRET bağımsız rastgele bir sunucu sırrıdır.
2. Erişim belirteci kancası client_id için güvenilir kayıt üzerinden portfolio_resource ve portfolio_scope özel iddialarını üretmelidir. Varsayılan izin yalnız portfolio.read olmalıdır. portfolio.write ancak kullanıcı onaylı akış testinden sonra açılmalıdır. Kanca ve OAuth izin ekranı henüz yoktur. Kimliği sunucu doğrular. Standart Supabase oturumu araç çağrısına yetmez.
3. ChatGPT’de özel bağlayıcı oluşturma ekranına HTTPS /mcp adresini ekleyip OAuth seçin. Claude’da Ayarlar içindeki Bağlayıcılar bölümünden özel bağlayıcıya aynı adresi girin. Her istemcinin gösterdiği dönüş URL’sini kendi OAuth kaydına ekleyin. Gizli değerleri sohbete veya istemci talimatlarına koymayın.
4. Önce yetkisiz isteğin 401 döndüğünü, ardından yalnız okuma araçlarının listelendiğini sınayın. Vercel koruması tüm site için kapatılmamalıdır. İstemci uyumluluğu, özel kapsamlar, gerçek OAuth akışı ve yazma izinleri doğrulanmadan etkinleştirmeyin.

[OpenAI MCP](https://developers.openai.com/api/docs/guides/tools-connectors-mcp) · [Claude bağlayıcılar](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities) · [Supabase OAuth](https://supabase.com/docs/guides/auth/oauth-server/token-security)
