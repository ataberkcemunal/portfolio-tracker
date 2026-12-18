"use client";
import Welcome from "./Welcome";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Desk, { Opening } from "./Desk";
import type { Archive, Bars, Book, Price, SpendingData } from "../lib/engine";
async function api(method: string, data?: unknown) {
  const res = await fetch("/api/book", {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok)
    throw Error(
      res.status === 409
        ? "Başka oturumda değişiklik var. Yeniden giriş yapın."
        : "İşlem reddedildi. Oturum ve yapılandırmayı kontrol edin.",
    );
  return res.json();
}
export default function Home() {
  const [session, start] = useState<{
      book?: Book;
      prices?: Archive | null;
      live?: { live: Price[]; rates: Bars[] } | null;
      spending?: SpendingData | null;
    } | null>(null),
    rev = useRef(0),
    [error, warn] = useState("");
  const [checking, checked] = useState(true),
    [pending, wait] = useState(false),
    [visible, reveal] = useState(false);
  useEffect(() => {
    let active = true;
    api("GET")
      .then((data) => {
        if (active) {
          rev.current = data.revision;
          start(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) checked(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    warn("");
    wait(true);
    reveal(false);
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    e.currentTarget.reset();
    try {
      await api("POST", fields);
      const data = await api("GET");
      rev.current = data.revision;
      start(data);
    } catch {
      warn(
        "Giriş yapılamadı. Hesap veya sunucu yapılandırmasını kontrol edin.",
      );
    } finally {
      wait(false);
    }
  }
  if (session)
    return (
      <Desk
        initial={session.book}
        prices={session.prices}
        recent={session.live}
        spending={session.spending}
        onSave={async (book, fix) => {
          rev.current = (
            await api("PUT", { revision: rev.current, ...(fix ? { fix } : { book }) })
          ).revision;
        }}
        onPrices={async (turn, since, past) => {
          const res = await fetch("/api/prices", {
            signal: AbortSignal.timeout(60_000),
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ turn, since, past }),
          });
          if (!res.ok) throw Error("Fiyatlar alınamadı");
          return res.json();
        }}
        onExpense={async (edits, seen) => {
          const res = await fetch("/api/spending", {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ edits, seen }),
          });
          if (!res.ok) throw Error("Harcama kaydedilemedi");
          return res.json();
        }}
        logout={async (all) => {
          start(null);
          wait(true);
          try {
            await api("DELETE", { all: all === true });
          } catch {
            warn(
              all
                ? "Diğer cihazlardaki oturumlar kapatılamadı. Yeniden giriş yapıp tekrar dene."
                : "Bu cihazdan çıkıldı ancak sunucudaki oturum kapatılamadı. Yeniden giriş yapıp tüm cihazlardan çık.",
            );
          } finally {
            wait(false);
          }
        }}
      />
    );
  if (checking) return <Opening />;
  return (
    <Welcome mode="login">
      <div className="eyebrow">ÖZEL HESAP</div>
      <h1>Oturum aç</h1>
      <p>Portföyüne erişmek için hesap bilgilerini gir.</p>
      <form onSubmit={login}>
        <label>
          E-posta
          <input
            placeholder="E-posta adresin"
            required
            name="email"
            type="email"
            autoComplete="username"
          />
        </label>
        <label>
          Parola
          <span className="pass">
            <input
              placeholder="Parolan"
              required
              name="password"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
            />
            <button type="button" onClick={() => reveal(!visible)}>
              {visible ? "Gizle" : "Göster"}
            </button>
          </span>
        </label>
        <button disabled={pending} className="primary">
          {pending ? "Kontrol ediliyor…" : "Oturum aç →"}
        </button>
        <p>
          Bu cihazda oturumun açık kalır. Ortak bilgisayarda işin bitince
          oturumu kapat.
        </p>
      </form>
      {error && (
        <p className="loss" role="alert">
          {error}
        </p>
      )}
    </Welcome>
  );
}
