import type { ReactNode } from "react";

// Varlık dağılımı halkasından kurulan P harfi. app/icon.svg ile aynı çizimdir.
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      strokeWidth="5.6"
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="9" fill="#087e65" />
      <path
        d="M11.2 30.4V15a7.4 7.4 0 1 1 7.4 7.4A7.4 7.4 0 0 1 11.2 15"
        stroke="#fff"
      />
      <path d="M18.6 7.6A7.4 7.4 0 0 1 26 15" stroke="#7ff0c8" />
      <path d="M18.6 15V4M18.6 15H30" stroke="#087e65" strokeWidth="1.5" />
    </svg>
  );
}
export function Brand() {
  return (
    <h2>
      <Logo />
      Portföyüm
    </h2>
  );
}
export default function Welcome({
  children,
  mode,
}: {
  children: ReactNode;
  mode: "login" | "import" | "local";
}) {
  return (
    <main className="gate">
      <div className="welcome">
        <div className="cover">
          <Brand />
          <div className="intro">
            <strong>
              Portföyün ve
              <br />
              kişisel servetin<span>.</span>
            </strong>
            <p>
              Yatırım getirisini ayrı izle, gelir ve harcamalarının servetine
              etkisini gör.
            </p>
          </div>
          <svg
            className="contours"
            viewBox="0 0 600 340"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="teal">
                <stop stopColor="#20ba9a" />
                <stop offset=".59" stopColor="#98f6cf" />
                <stop offset="1" stopColor="#33d7c4" />
              </linearGradient>
            </defs>
            {Array.from({ length: 42 }, (_, i) => (
              <path
                key={i}
                d={`M-20 ${90 + i * 6} C115 ${250 + i * 3} 210 ${6 + i * 9} 340 ${125 + i * 5} S540 ${30 + i * 7} 630 ${15 + i * 6}`}
                stroke="url(#teal)"
                opacity={0.85 - i * 0.016}
                fill="none"
                strokeWidth="1.3"
              />
            ))}
          </svg>
          <div className="coverFoot">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <path d="M5 5l7-3 7 3v7q0 6-7 10-7-4-7-10zM8 12l3 3 5-6" />
            </svg>
            {mode === "local" ? "Yerel kullanım" : "Kişisel hesap"}
          </div>
        </div>
        <section className="entry">
          <div className="entryContent">{children}</div>
        </section>
      </div>
    </main>
  );
}
