import "./style.css";
export const metadata = {
  title: "Portföyüm",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    // Koyu tema ilk çizimden önce uygulanır.
    <html lang="tr" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("portfoyum-gorunum")==="dark")document.documentElement.dataset.theme="dark"}catch{}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
