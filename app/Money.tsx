"use client";
import { pack } from "../lib/journal";
import { buyingPower, cardName, fxDeal, incomePlan, latest, sum, type Entry } from "../lib/engine";
import type { View } from "./Invest";
import { age, amount, cell, day, Delta, fmt, Lira, lira, moment, Money, percent, save, signed, Stat, Table, unit } from "./ui";
import { Decimal as D } from "decimal.js";

// Cümle içinde TL karşılığı parantezle yazılır.
const both = (x: D.Value, c: string) => fmt(x, c) + (lira(x, c) ? ` (${lira(x, c)})` : "");
export function Accounts({ v }: { v: View }) {
  const fx = v.market && [...latest(v.market.archive.fx).values()],
    moves = v.worth.map((w) => w.drift),
    drift = moves.some((x) => !x) ? null : sum(moves.map((x) => x!)),
    today = v.worth.at(-1)!.drift;
  return (
    <>
      <div className="stats">
        <Stat name="Nakit ve takas" sub="Güncel kurla TL karşılığı">
          {fmt(v.cash)}
        </Stat>
        {v.s.accounts.some((a) => a.ccy !== "TRY") && (
          <Stat name="Nakit dövizin kur farkı" sub={`Bugün ${signed(today)} · Toplam kâr/zarara dahil`}>
            <Delta value={drift} />
          </Stat>
        )}
        {fx?.map((x) => (
          <Stat key={x.symbol} name={x.symbol + " / TL"} sub={`${x.provider} · ${moment(x)}${age(x) ? " · Eski" : ""}`}>
            {unit(x)}
          </Stat>
        ))}
      </div>
      <Table
        head="Hesap|Çekilebilir (kayıtlı)|Alım gücü (kayıtlı)|Takasta|TL karşılığı"
        rows={v.s.accounts.map((a, i) => [
          a.name,
          cell(a.free, a.ccy),
          cell(buyingPower(a), a.ccy),
          cell(a.pending, a.ccy),
          fmt(v.balances[i]),
        ])}
      />
      <p className="note">Aracı A TL alım gücüne takastaki bakiye dahildir. Hesaplanan ancak deftere işlenmemiş nema bu bakiyelere dahil değildir.</p>
      {!!v.nema.length && <h3>Aracı A nema</h3>}
      <div className="lead">
        {v.nema.map((x) => {
          const waiting = sum(x.credits.map((c) => c.amount)),
            free = x.pending.times(x.rule.rate).div(365).times(new D(1).minus(x.rule.tax));
          return (
            <section className="yield" key={x.account}>
              <div className="row">
                <b>{x.account}</b>
                <small>Yıllık {percent(new D(x.rule.rate).times(100)).slice(1)}</small>
              </div>
              <dl className="changes">
                <div>
                  <dt>Nemalanan bakiye</dt>
                  <dd><Money x={x.daily.gt(0) ? x.base : 0} c={x.ccy} /></dd>
                </div>
                <div>
                  <dt>Bugünün net getirisi</dt>
                  <dd><Money x={x.daily} c={x.ccy} /></dd>
                </div>
                <div>
                  <dt>Biriken, deftere işlenmemiş</dt>
                  <dd><Money x={waiting} c={x.ccy} /></dd>
                </div>
              </dl>
              <p className="note">
                {x.daily.gt(0)
                  ? `${x.rule.cutoff} bakiyesine göre. Bakiyene 00:30’da yansır.`
                  : x.pending.gt(0)
                    ? `${both(x.pending, x.ccy)} takasta, nemalanmıyor. Serbest kalınca günde yaklaşık ${both(free, x.ccy)} getirir.`
                    : new D(x.rule.min).gt(0) && x.base.lt(x.rule.min)
                      ? `Bakiye ${fmt(x.rule.min, x.ccy, 0)} altında, nema işlemiyor.`
                      : "Nemalanacak bakiye yok."}
              </p>
              {waiting.gt(0) && (
                <button onClick={() => v.add({ kind: "Nema", account: x.account, amount: waiting.toFixed(2) })}>
                  Deftere işle
                </button>
              )}
            </section>
          );
        })}
      </div>
      {!!v.nema.length && (
        <p className="note">
          Getiri hesaplanır ve bakiyene eklenir. Ekstrende kesin tutarı görünce Nema olarak işle, hesaplananın yerine
          geçer. Kesim saatinden sonra gelen parada işlemin saatini yazman yeterli.
        </p>
      )}
    </>
  );
}
export function Income({ v }: { v: View }) {
  const plan = v.book.flows.find((t) => t[3] === "Planlandı");
  // Gerçekleşmiş gelir kendi gününün kuruyla TL'ye çevrilir.
  const then = (ccy: string, date: string) => (v.market ? fxDeal(v.market.archive, ccy, date) : null),
    ccyOf = (e: Entry) => v.s.accounts.find((a) => a.name === e.account)!.ccy,
    earned = (ccy: string) => {
      const parts = v.s.entries
        .filter((e) => e.kind === "Nema" && ccyOf(e) === ccy)
        .map((e) => then(ccy, e.date)?.times(e.amount));
      return ccy === "TRY" || parts.some((x) => !x) ? null : fmt(sum(parts.map((x) => x!)));
    };
  return (
    <>
      <div className="stats">
        <Stat name="Gerçekleşen maaş" sub="Masraf iadeleri hariç">
          {fmt(v.s.salary)}
        </Stat>
        {[...v.s.interest].map(([ccy, x]) => (
          <Stat key={ccy} name="Nema" sub="Kâr/zarara dahil">
            {fmt(x, ccy)}
            <Lira of={earned(ccy)} past />
          </Stat>
        ))}
        {plan && (
          <Stat name="Planlanan maaş" sub={`Her ayın ${plan[0]?.slice(-2)}. günü`}>
            {fmt(plan[6])}
          </Stat>
        )}
      </div>
      <Table
        head="Tarih|Tür|Durum|Kurum|Tutar"
        rows={[
          ...v.s.entries
            .filter((e) => ["Maaş", "Masraf İadesi", "Nema"].includes(e.kind))
            .map((e) => [
              day(e.date),
              e.kind,
              "Gerçekleşti",
              e.account,
              cell(e.amount, ccyOf(e), then(ccyOf(e), e.date)),
            ]),
          ...v.book.flows
            .filter((t) => t[3] !== "Planlandı")
            .map((t) => [day(t[0]), t[2]!, t[3]!, t[4]!, cell(t[6], t[5]!, then(t[5]!, t[0]!))]),
        ]}
      />
      {plan && (
        <>
          <Table
            head="Planlanan tarih|Kurum|Maaş|Durum"
            rows={incomePlan(v.book).map((item) => [
              day(item.date),
              item.bank!,
              fmt(item.amount),
              item.matched ? "Tarih ve tutar eşleşti" : "Planlandı",
            ])}
          />
          <p className="note">Planlanan maaş, gerçekleşen kayıt eklendiğinde servete yansır.</p>
        </>
      )}
    </>
  );
}
export function Debts({ v }: { v: View }) {
  const now = v.worth.at(-1)!,
    debt = v.book.debt[0],
    moves = v.s.entries.filter((e) => e.kind === "Emanet"),
    link = [...moves].sort((a, b) => a.date.localeCompare(b.date)).at(-1),
    track = link && v.perf.tracks.find((t) => t.symbol === link.symbol && t.account === v.s.accounts.find((a) => a.name === link.account)?.bank),
    over = track?.value && D.max(0, track.value.minus(link!.amount));
  const home = v.s.accounts.find((a) => a.ccy === "TRY" && (!track || a.bank === track.account))?.name;
  return (
    <>
      <div className="stats">
        {link ? (
          <>
            <Stat name={"Emanet · " + (debt?.[1] ?? "")} sub={`${link.symbol} içinde, servetinden düşülür`}>
              {fmt(now.lent)}
            </Stat>
            <Stat name="Verilen anapara" sub="Zarar olursa emanet azalır">
              {fmt(link.amount)}
            </Stat>
            <Stat name="Sana kalan kâr" sub={`${link.symbol} değerinin anaparayı aşan bölümü`}>
              {fmt(over)}
            </Stat>
          </>
        ) : (
          <Stat name={debt?.[0] ?? "Anapara"} sub="Tamamı servetinden düşülür">
            {fmt(v.s.debt)}
          </Stat>
        )}
        <Stat name="Diğer borçlar" sub="Kart borçları">
          {fmt(link ? now.owed : sum([...v.s.cards.values()]))}
        </Stat>
      </div>
      {debt && (
        <section>
          <div className="row">
            <h3>Emanet paranın durduğu varlık</h3>
            <button onClick={() => v.add({ kind: "Emanet", account: home, amount: link?.amount ?? v.s.principal.toFixed() })}>
              {link ? "Varlığı değiştir" : "Varlığa bağla"}
            </button>
          </div>
          <p>
            Anaparayı aşan kâr senindir. Varlık anaparanın altına inerse zarar emanet sahibinindir, senin servetini ve
            kâr/zararını etkilemez. Aynı varlığa kendi paranı da koyduysan değer düşerken önce o bölüm azalır.
          </p>
        </section>
      )}
      <Table
        head="Tarih|Hareket|Varlık|Tutar|Hesap"
        rows={v.s.entries
          .filter((e) => e.kind === "Borç iadesi" || e.kind === "Emanet")
          .map((e) => [day(e.date), e.kind, e.symbol ?? "—", fmt(e.amount), e.account])}
      />
    </>
  );
}
export function Records({ v, pick }: { v: View; pick: (e: Entry) => void }) {
  const list = v.book.events;
  return (
    <>
      <Table
        head="Tarih|Hareket|Hesap|Hedef|Tutar|Not|Durum"
        rows={list.map((e) => [
          day(e.date),
          e.kind,
          e.account,
          (e.kind.startsWith("Kart") ? cardName(e.target) : e.target) || e.symbol || "—",
          e.received ? `${amount(e.amount)} → ${amount(e.received)} · Kur ${amount(e.rate!)} · Komisyon ${amount(e.fee!)}` : amount(e.amount),
          e.note,
          v.s.status.get(e.id)!,
        ])}
        pick={(i) => pick(list[i])}
      />
      <p className="note">
        Yanlış bir hareketi düzeltmek veya iptal etmek için satırına tıkla. Eski kayıt silinmez, durumu değişir.
      </p>
    </>
  );
}
export function Checks({ v, load, masked }: { v: View; load: (f: File) => void; masked: boolean }) {
  return (
    <>
      <section>
        <h3>İçe aktarma</h3>
        <p>Doğrulanmış hareket CSV’si · noktalı virgül, ondalık nokta</p>
        <button
          onClick={() =>
            save("sablon.csv", "date;kind;account;target;amount;note;symbol;qty;fee;tax\n")
          }
        >
          Şablon ↓
        </button>{" "}
        <input
          type="file"
          accept=".csv"
          aria-label="Hareket CSV dosyası"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) load(f);
            e.target.value = "";
          }}
        />
      </section>
      <h3>Açılış kontrolleri · {day(v.book.history.at(-1)![0])}</h3>
      {masked ? (
        <section>Tutarlar gizli.</section>
      ) : (
        [...v.book.diff, ...v.book.issues].map((r, i) => (
          <section key={i}>
            <b>
              {r[0]} · {r[1]}
            </b>
            <p>
              {r.length === 5
                ? r[2] + " · Excel " + (r[3] ?? "bilinmiyor") + " / Notion " + (r[4] ?? "bilinmiyor")
                : r.slice(2).join(" ")}
            </p>
          </section>
        ))
      )}
      {!!v.market?.problems.length && (
        <section>
          <h3>Fiyat uyarıları</h3>
          {v.market.problems.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </section>
      )}
    </>
  );
}
export function Settings({
  dark, toggleTheme, v,
  online,
  logout,
}: {
  v: View;
  dark: boolean;
  toggleTheme: () => void;
  online: boolean;
  logout?: (all?: boolean) => void;
}) {
  return (
    <>
    <section>
      <h3>Görünüm</h3>
      <div className="setting">
        <label htmlFor="currency">Yabancı hisselerde para birimi</label>
        <select id="currency" value={v.currency} onChange={(e) => v.prefer(e.target.value as View["currency"])}>
          <option value="auto">Otomatik</option>
          <option value="TRY">TL öncelikli</option>
          <option value="USD">USD öncelikli</option>
        </select>
      </div>
      <small>Otomatik görünümde fiyat ve getiri USD, pozisyon değeri TL ile başlar. Portföy toplamları TL kalır.</small>
      <div className="setting">Koyu tema
        <button role="switch" aria-label="Koyu tema" aria-checked={dark} onClick={toggleTheme}><i className="switch" /></button>
      </div>
    </section>
    <section>
      <h3>Veri yönetimi</h3>
      <p>
        {online ? "Supabase" : "Yerel çalışma"} · {v.book.events.length} ek hareket. JSON yedeği tüm
        finansal kayıtlarını, kart ekstrelerini ve harcama düzenlemelerini içerir. Güvenli bir yerde sakla.
      </p>
      {!v.spending && <p className="loss">Ekstreler ve düzenlemeler okunamadı, şimdi alacağın yedekte olmaz. Önce sayfayı yenile.</p>}
      <button onClick={() => save("portfolio.json", JSON.stringify(pack(v.book, v.spending)))}>JSON yedeği ↓</button>{" "}
      <p>
        Güncel fiyatlar ayrı arşivde durur, JSON yedeğine girmez ve defter kaydını değiştirmez.
      </p>
    </section>
    <section>
      <h3>Güvenlik</h3>
      <div className="tools">
        <button onClick={() => (logout ? logout() : location.reload())}>Oturumu kapat</button>
        {logout && <button onClick={() => logout(true)}>Tüm cihazlardan çık</button>}
      </div>
    </section>
    </>
  );
}
