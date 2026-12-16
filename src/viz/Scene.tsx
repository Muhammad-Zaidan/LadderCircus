import type { ReactNode } from 'react';
import type { Lang } from '../i18n';
import { readBit, type SimState } from '../core/simulator';
import type { Project, Tag } from '../core/types';
import type { Coupling } from '../vc/couple';

/* Animated machine scenes. Everything is driven by the simulator state (and the plant state when the
   template has one), so what moves on screen is exactly what the ladder commands. */

interface Ctx {
  bit: (n: string) => boolean;
  word: (n: string) => number;
  timer: (n: string) => { acc: number; done: boolean; pt: number };
  counter: (n: string) => { cv: number; pv: number };
  plant: Record<string, number> | null;
  t: number;
  L: (id: string, en: string) => string;
  tags: Tag[];
}

const W = 640, H = 270;

function Frame({ children, label }: { children: ReactNode; label: string }) {
  return <svg className="scene" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>{children}</svg>;
}

function Lamp({ x, y, on, color = 'live', label, r = 13 }: { x: number; y: number; on: boolean; color?: 'live' | 'stop' | 'amber' | 'sel'; label?: string; r?: number }) {
  return (
    <g>
      {on && <circle cx={x} cy={y} r={r + 7} className={`glow ${color}`} />}
      <circle cx={x} cy={y} r={r} className={`lamp-body ${on ? `on ${color}` : ''}`} />
      {label && <text x={x} y={y + r + 15} className="sl">{label}</text>}
    </g>
  );
}

/** Motor seen from the fan end: blades rotate while running; `dir` -1 for reverse; `speed` 0..1 */
function Motor({ x, y, run, label, dir = 1, speed = 1, t, trip }: { x: number; y: number; run: boolean; label: string; dir?: number; speed?: number; t: number; trip?: boolean }) {
  const angle = run ? ((t / 1000) * 540 * speed * dir) % 360 : 0;
  return (
    <g>
      <rect x={x - 34} y={y - 30} width={68} height={60} rx={10} className={`motor-body ${run ? 'on' : ''} ${trip ? 'trip' : ''}`} />
      <rect x={x - 42} y={y + 26} width={84} height={8} rx={2} className="motor-foot" />
      <g transform={`rotate(${angle} ${x} ${y})`}>
        {[0, 72, 144, 216, 288].map((a) => <path key={a} d={`M ${x} ${y} l 6 -20 l -12 0 z`} transform={`rotate(${a} ${x} ${y})`} className="blade" />)}
      </g>
      <circle cx={x} cy={y} r={5} className="hub" />
      {run && <path d={dir > 0 ? `M ${x + 26} ${y - 38} a 30 30 0 0 1 14 18` : `M ${x - 26} ${y - 38} a 30 30 0 0 0 -14 18`} className="dir-arrow" markerEnd="url(#arr)" />}
      <text x={x} y={y + 52} className="sl">{label}</text>
      {trip && <text x={x} y={y - 40} className="sl stop">TRIP</text>}
    </g>
  );
}

const Defs = () => (
  <defs>
    <marker id="arr" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" className="arrowhead" /></marker>
    <pattern id="belt" width="16" height="10" patternUnits="userSpaceOnUse"><path d="M0 10 L8 0" className="belt-line" /></pattern>
  </defs>
);

function Tank({ x, y, w, h, level, label, children }: { x: number; y: number; w: number; h: number; level: number; label?: string; children?: ReactNode }) {
  const lh = Math.max(0, Math.min(1, level)) * (h - 6);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={8} className="tank" />
      <rect x={x + 3} y={y + h - 3 - lh} width={w - 6} height={lh} rx={5} className="water" />
      {lh > 4 && <path d={`M ${x + 3} ${y + h - 3 - lh} q ${w / 4} -4 ${w / 2 - 3} 0 t ${w / 2 - 3} 0`} className="wave" />}
      {children}
      {label && <text x={x + w / 2} y={y + h + 18} className="sl">{label}</text>}
    </g>
  );
}

function Valve({ x, y, open, label }: { x: number; y: number; open: boolean; label: string }) {
  return (
    <g>
      <path d={`M ${x - 12} ${y - 8} L ${x + 12} ${y + 8} L ${x + 12} ${y - 8} L ${x - 12} ${y + 8} Z`} className={`valve ${open ? 'on' : ''}`} />
      <text x={x} y={y + 24} className="sl">{label}</text>
    </g>
  );
}

function Bar({ x, y, w, frac, label }: { x: number; y: number; w: number; frac: number; label: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={6} rx={3} className="bar-bg" />
      <rect x={x} y={y} width={w * Math.max(0, Math.min(1, frac))} height={6} rx={3} className="bar-fg" />
      <text x={x} y={y - 5} className="sl left">{label}</text>
    </g>
  );
}

/* ---------------------------------------------------------------- scenes */
type SceneFn = (c: Ctx) => ReactNode;

const motorScene: SceneFn = (c) => (
  <>
    <Motor x={W / 2} y={120} run={c.bit('KM1')} label="KM1" t={c.t} trip={c.bit('OL')} />
    <g transform="translate(90 70)"><Lamp x={0} y={0} on={c.bit('KM1')} label={c.L('Jalan', 'Run')} /><Lamp x={0} y={70} on={c.bit('OL')} color="stop" label="Trip" /></g>
    {c.tags.some((t) => t.name === 'JOG') && <text x={W / 2} y={230} className="sl">{c.bit('M_RUN') ? c.L('Mode jalan terus', 'Continuous run') : c.bit('KM1') ? 'JOG' : ''}</text>}
  </>
);

const starDelta: SceneFn = (c) => {
  const star = c.bit('KM_STAR'), delta = c.bit('KM_DELTA'), main = c.bit('KM_MAIN');
  const speed = main && delta ? 1 : main && star ? 0.58 : 0;
  const tm = c.timer('T_STAR');
  const cx = 440, cy = 120, R = 46;
  const pts = [0, 120, 240].map((a) => [cx + R * Math.sin((a * Math.PI) / 180), cy - R * Math.cos((a * Math.PI) / 180)]);
  return (
    <>
      <Motor x={150} y={120} run={speed > 0} speed={speed} label={speed === 1 ? c.L('Segitiga: kecepatan penuh', 'Delta: full speed') : speed > 0 ? c.L('Bintang: arus start kecil', 'Star: low starting current') : c.L('Berhenti', 'Stopped')} t={c.t} trip={c.bit('OL')} />
      <text x={cx} y={36} className="sl">{star ? c.L('Hubungan bintang (Y)', 'Star connection (Y)') : delta ? c.L('Hubungan segitiga (Δ)', 'Delta connection (Δ)') : c.L('Kumparan motor', 'Motor windings')}</text>
      {pts.map(([x, y], i) => {
        const [nx, ny] = pts[(i + 1) % 3];
        return (
          <g key={i}>
            <line x1={x} y1={y} x2={star ? cx : nx} y2={star ? cy : ny} className={`winding ${star || delta ? 'on' : ''}`} />
            <circle cx={x} cy={y} r={5} className="term-dot" />
            <text x={x + (x > cx ? 14 : x < cx ? -14 : 0)} y={y - 10} className="sl">{['U', 'V', 'W'][i]}</text>
          </g>
        );
      })}
      {star && <circle cx={cx} cy={cy} r={5} className="term-dot on" />}
      <Bar x={360} y={215} w={160} frac={tm.pt ? tm.acc / tm.pt : 0} label={`T_STAR ${(tm.acc / 1000).toFixed(1)} / ${(tm.pt / 1000).toFixed(1)} s`} />
      <g transform="translate(560 60)">
        <Lamp x={0} y={0} on={main} label="MAIN" r={10} />
        <Lamp x={0} y={55} on={star} color="amber" label="STAR" r={10} />
        <Lamp x={0} y={110} on={delta} label="DELTA" r={10} />
      </g>
    </>
  );
};

const fwdRev: SceneFn = (c) => {
  const f = c.bit('KM_FWD'), r = c.bit('KM_REV');
  return (
    <>
      <Motor x={W / 2} y={115} run={f || r} dir={r ? -1 : 1} label={f ? c.L('Putar maju', 'Forward') : r ? c.L('Putar mundur', 'Reverse') : c.L('Berhenti', 'Stopped')} t={c.t} trip={c.bit('OL')} />
      <g transform="translate(150 90)"><Lamp x={0} y={0} on={f} label="FWD" /></g>
      <g transform="translate(490 90)"><Lamp x={0} y={0} on={r} color="amber" label="REV" /></g>
      <text x={W / 2} y={235} className="sl muted">{c.L('Interlock: kedua kontaktor tidak pernah ON bersamaan', 'Interlock: both contactors are never on together')}</text>
    </>
  );
};

const sequential: SceneFn = (c) => {
  const ms = c.tags.filter((t) => /^KM\d+$/.test(t.name)).map((t) => t.name);
  const gap = Math.min(150, (W - 80) / ms.length);
  const x0 = W / 2 - (gap * (ms.length - 1)) / 2;
  return (
    <>
      {ms.map((m, i) => {
        const tm = c.tags.find((t) => t.name === `T${i + 1}`) ? c.timer(`T${i + 1}`) : null;
        return (
          <g key={m}>
            <Motor x={x0 + i * gap} y={100} run={c.bit(m)} label={m} t={c.t} />
            {tm && <Bar x={x0 + i * gap + 10} y={200} w={gap - 30} frac={tm.pt ? tm.acc / tm.pt : 0} label={`T${i + 1}`} />}
          </g>
        );
      })}
    </>
  );
};

const conveyor: SceneFn = (c) => {
  const pos = c.plant?.pos ?? 0;
  const run = c.bit('MOTOR');
  const cn = c.counter('C_BATCH');
  const pitch = 0.25 * 460 / 0.25 / 4; // px per box
  const off = ((pos / 0.25) % 1) * pitch;
  const eye = c.bit('SENSOR');
  return (
    <>
      <rect x={70} y={150} width={480} height={22} rx={11} className="belt" />
      <rect x={70} y={150} width={480} height={22} rx={11} fill="url(#belt)" className={run ? 'belt-move' : ''} style={{ transform: `translateX(${run ? (off % 16) : 0}px)` }} />
      {Array.from({ length: 5 }, (_, i) => {
        const bx = 70 + ((i * pitch + off) % (pitch * 5)) - 20;
        return bx > 50 && bx < 540 ? <rect key={i} x={bx} y={118} width={38} height={32} rx={3} className="box" /> : null;
      })}
      <line x1={400} y1={100} x2={400} y2={150} className={`beam ${eye ? 'on' : ''}`} />
      <rect x={392} y={88} width={16} height={14} rx={2} className="eye" />
      <text x={400} y={80} className="sl">SENSOR</text>
      <Motor x={600} y={161} run={run} label="" t={c.t} />
      <text x={150} y={60} className="big">{cn.cv} / {cn.pv}</text>
      <text x={150} y={82} className="sl left">{c.L('produk dihitung', 'products counted')}</text>
      <g transform="translate(300 50)"><Lamp x={0} y={0} on={c.bit('H_FULL')} color="amber" label={c.L('Batch penuh', 'Batch full')} /></g>
    </>
  );
};

function tankCommon(c: Ctx, level: number, extra: ReactNode) {
  const pump = c.bit('PUMP');
  return (
    <>
      <Tank x={250} y={40} w={150} h={190} level={level} label={`${Math.round(level * 100)} %`}>{extra}</Tank>
      <Motor x={110} y={190} run={pump} label="PUMP" t={c.t} />
      <path d="M 144 190 H 200 V 30 H 300 V 44" className={`pipe ${pump ? 'flow' : ''}`} />
      <path d="M 400 215 H 470" className="pipe flow" />
      <text x={510} y={219} className="sl">{c.L('pemakaian', 'consumption')}</text>
    </>
  );
}

const tankLevel: SceneFn = (c) => {
  const lvl = c.plant?.level ?? 0;
  return tankCommon(c, lvl, (
    <>
      <g><line x1={250} y1={40 + 190 * (1 - 0.85)} x2={410} y2={40 + 190 * (1 - 0.85)} className="mark" /><Lamp x={430} y={40 + 190 * 0.15} on={c.bit('LS_HIGH')} r={8} label="LS_HIGH" /></g>
      <g><line x1={250} y1={40 + 190 * (1 - 0.25)} x2={410} y2={40 + 190 * (1 - 0.25)} className="mark" /><Lamp x={430} y={40 + 190 * 0.75} on={c.bit('LS_LOW')} r={8} label="LS_LOW" /></g>
      <g transform="translate(560 60)"><Lamp x={0} y={0} on={c.bit('H_LOW')} color="stop" label={c.L('Kosong', 'Empty')} /></g>
    </>
  ));
};

const analogLevel: SceneFn = (c) => {
  const lvl = c.plant?.level ?? 0;
  const pct = c.word('LEVEL_PCT');
  return (
    <>
      {tankCommon(c, lvl, null)}
      <text x={540} y={80} className="big">{pct} %</text>
      <text x={540} y={100} className="sl">LEVEL_PCT</text>
      <text x={540} y={125} className="sl mono">RAW {c.word('LEVEL_RAW')}</text>
      <g transform="translate(510 160)"><Lamp x={0} y={0} on={c.bit('H_HIGH')} color="stop" r={9} label="HIGH" /><Lamp x={60} y={0} on={c.bit('H_LOW')} color="amber" r={9} label="LOW" /></g>
    </>
  );
};

const temperature: SceneFn = (c) => {
  const temp = c.plant?.temp ?? 25;
  const heat = c.bit('HEATER');
  const range = 200;
  return (
    <>
      <rect x={150} y={50} width={230} height={170} rx={12} className="oven" />
      {[0, 1, 2].map((i) => <path key={i} d={`M 175 ${180 + i * 0} q 15 -14 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0`} transform={`translate(0 ${i * 12})`} className={`coil-heat ${heat ? 'on' : ''}`} />)}
      <text x={265} y={110} className="big">{temp.toFixed(1)} °C</text>
      <text x={265} y={132} className="sl">{heat ? c.L('Heater menyala', 'Heater on') : c.L('Heater mati', 'Heater off')}</text>
      <rect x={470} y={40} width={18} height={180} rx={9} className="thermo" />
      <rect x={473} y={40 + 177 * (1 - Math.min(1, temp / range))} width={12} height={177 * Math.min(1, temp / range)} rx={6} className="mercury" />
      <text x={500} y={45} className="sl left">{range} °C</text>
      <text x={500} y={222} className="sl left">0 °C</text>
      <g transform="translate(580 90)"><Lamp x={0} y={0} on={c.bit('H_OVERTEMP')} color="stop" label={c.L('Suhu lebih', 'Over temp')} /></g>
    </>
  );
};

const mixing: SceneFn = (c) => {
  const lvl = c.plant?.level ?? 0, rot = c.plant?.rot ?? 0;
  return (
    <>
      <Tank x={240} y={50} w={170} h={170} level={lvl}>
        <line x1={325} y1={30} x2={325} y2={190} className="shaft" />
        <g transform={`translate(325 190) scale(${Math.cos((rot * Math.PI) / 180)} 1)`}><rect x={-40} y={-5} width={80} height={10} rx={4} className="paddle" /></g>
      </Tank>
      <rect x={300} y={14} width={50} height={22} rx={4} className={`mixer-motor ${c.bit('MIXER') ? 'on' : ''}`} />
      <path d="M 120 70 H 240" className={`pipe ${c.bit('V_IN') ? 'flow' : ''}`} />
      <Valve x={170} y={70} open={c.bit('V_IN')} label="V_IN" />
      <path d="M 410 205 H 540" className={`pipe ${c.bit('V_OUT') ? 'flow' : ''}`} />
      <Valve x={480} y={205} open={c.bit('V_OUT')} label="V_OUT" />
      <g transform="translate(470 60)">
        {['S1_FILL', 'S2_MIX', 'S3_DRAIN'].map((s, i) => <Lamp key={s} x={i * 50} y={0} on={c.bit(s)} r={9} label={`${i + 1}`} />)}
      </g>
      <Bar x={470} y={120} w={130} frac={c.timer('T_MIX').pt ? c.timer('T_MIX').acc / c.timer('T_MIX').pt : 0} label="T_MIX" />
    </>
  );
};

const filling: SceneFn = (c) => {
  const pos = c.plant?.pos ?? 0, fill = c.plant?.fill ?? 0;
  const spacing = 0.3 * 600;
  return (
    <>
      <rect x={40} y={190} width={560} height={16} rx={8} className="belt" />
      {Array.from({ length: 5 }, (_, i) => {
        const x = (((pos * 600) + i * spacing) % (spacing * 5)) - 60;
        const phase = (((pos % 0.3) + 0.3) % 0.3);
        const under = Math.abs(x + 30 - 320) < 22;
        const f = under ? fill : x + 30 > 340 ? 1 : 0;
        void phase;
        return x > -40 && x < 600 ? (
          <g key={i}>
            <rect x={x + 16} y={130} width={28} height={60} rx={6} className="bottle" />
            <rect x={x + 19} y={133 + 54 * (1 - f)} width={22} height={54 * f} rx={4} className="water" />
          </g>
        ) : null;
      })}
      <rect x={300} y={40} width={40} height={50} rx={6} className="nozzle" />
      {c.bit('V_FILL') && <line x1={320} y1={90} x2={320} y2={135} className="stream" />}
      <line x1={270} y1={160} x2={370} y2={160} className={`beam ${c.bit('BOTTLE') ? 'on' : ''}`} />
      <text x={320} y={30} className="sl">V_FILL</text>
      <text x={520} y={60} className="big">{c.plant?.filled ?? 0}</text>
      <text x={520} y={80} className="sl">{c.L('botol terisi', 'bottles filled')}</text>
    </>
  );
};

const traffic: SceneFn = (c) => {
  const head = (x: number, y: number, p: string, name: string) => (
    <g>
      <rect x={x - 20} y={y - 56} width={40} height={112} rx={8} className="signal" />
      <Lamp x={x} y={y - 32} on={c.bit(`${p}_RED`)} color="stop" r={12} />
      <Lamp x={x} y={y} on={c.bit(`${p}_YELLOW`)} color="amber" r={12} />
      <Lamp x={x} y={y + 32} on={c.bit(`${p}_GREEN`)} r={12} />
      <text x={x} y={y + 76} className="sl">{name}</text>
    </g>
  );
  return (
    <>
      <rect x={0} y={105} width={W} height={60} className="road" />
      <rect x={290} y={0} width={60} height={H} className="road" />
      <line x1={0} y1={135} x2={W} y2={135} className="lane" />
      <line x1={320} y1={0} x2={320} y2={H} className="lane" />
      {head(200, 140, 'A', c.L('Arah A', 'Direction A'))}
      {head(440, 140, 'B', c.L('Arah B', 'Direction B'))}
    </>
  );
};

const parking: SceneFn = (c) => {
  const open = c.bit('GATE_OPEN');
  return (
    <>
      <rect x={60} y={170} width={520} height={50} className="road" />
      <rect x={200} y={110} width={16} height={60} className="post" />
      <g transform={`rotate(${open ? -70 : 0} 208 116)`}><rect x={208} y={110} width={180} height={12} rx={4} className={`barrier ${open ? 'on' : ''}`} /></g>
      <text x={460} y={70} className="big">{c.word('COUNT')}</text>
      <text x={460} y={92} className="sl">{c.L('mobil di dalam', 'cars inside')}</text>
      <g transform="translate(110 70)"><Lamp x={0} y={0} on={c.bit('H_FULL')} color="stop" label={c.L('PENUH', 'FULL')} /></g>
      <Lamp x={150} y={200} on={c.bit('SENS_IN')} r={7} color="sel" label={c.L('masuk', 'in')} />
      <Lamp x={520} y={200} on={c.bit('SENS_OUT')} r={7} color="sel" label={c.L('keluar', 'out')} />
    </>
  );
};

const stair: SceneFn = (c) => {
  const on = c.bit('LAMP');
  const tm = c.timer('T_OFF');
  return (
    <>
      {on && <ellipse cx={320} cy={150} rx={240} ry={110} className="room-light" />}
      <path d="M 120 240 h 60 v -30 h 60 v -30 h 60 v -30 h 60 v -30 h 60 v -30 h 60" className="stairs" />
      <Lamp x={320} y={40} on={on} color="amber" r={16} label="" />
      <rect x={90} y={170} width={16} height={24} rx={3} className={`switch ${c.bit('PB_DOWN') ? 'on' : ''}`} />
      <rect x={520} y={50} width={16} height={24} rx={3} className={`switch ${c.bit('PB_UP') ? 'on' : ''}`} />
      <Bar x={420} y={230} w={170} frac={tm.pt ? tm.acc / tm.pt : 0} label={c.L('mati otomatis', 'auto off')} />
    </>
  );
};

const alarm: SceneFn = (c) => {
  const lamp = c.bit('H_ALARM'), horn = c.bit('BUZZER');
  return (
    <>
      <Lamp x={220} y={110} on={lamp} color="stop" r={40} />
      <text x={220} y={190} className="sl">{c.bit('M_ACKED') ? c.L('Sudah di-ACK', 'Acknowledged') : c.bit('M_ALARM') ? c.L('Belum di-ACK', 'Not acknowledged') : c.L('Normal', 'Normal')}</text>
      <path d="M 400 90 h 30 l 30 -25 v 90 l -30 -25 h -30 z" className={`horn ${horn ? 'on' : ''}`} />
      {horn && [0, 1, 2].map((i) => <path key={i} d={`M ${480 + i * 16} 80 q 14 30 0 60`} className="wave-snd" style={{ opacity: ((c.t / 300 + i) % 3) / 3 }} />)}
      <text x={440} y={190} className="sl">BUZZER</text>
    </>
  );
};

const pickPlace: SceneFn = (c) => {
  const z = c.plant?.z ?? 0, x = c.plant?.x ?? 0, g = c.plant?.grip ?? 0, carried = c.plant?.carried ?? 0, at = c.plant?.partAt ?? 0;
  const X = 150 + x * 320, Y = 70 + z * 110;
  return (
    <>
      <rect x={110} y={40} width={420} height={14} rx={4} className="rail-beam" />
      <rect x={X - 26} y={34} width={52} height={26} rx={4} className="carriage" />
      <rect x={X - 6} y={60} width={12} height={Y - 60} className="rod" />
      <rect x={X - 22} y={Y} width={44} height={12} rx={3} className="carriage" />
      <rect x={X - 22 + g * 10} y={Y + 12} width={6} height={26} className="finger" />
      <rect x={X + 16 - g * 10} y={Y + 12} width={6} height={26} className="finger" />
      {carried ? <rect x={X - 12} y={Y + 16} width={24} height={22} rx={2} className="box" /> : null}
      {!carried && at === 0 && <rect x={138} y={196} width={24} height={22} rx={2} className="box" />}
      {!carried && at === 1 && <rect x={458} y={196} width={24} height={22} rx={2} className="box" />}
      <rect x={110} y={218} width={90} height={10} className="table" />
      <rect x={430} y={218} width={90} height={10} className="table" />
      <text x={155} y={248} className="sl">{c.L('ambil', 'pick')}</text>
      <text x={475} y={248} className="sl">{c.L('taruh', 'place')}</text>
      <g transform="translate(570 40)">
        {['LS_UP', 'LS_DOWN', 'LS_LEFT', 'LS_RIGHT'].map((n, i) => <Lamp key={n} x={0} y={i * 50} on={c.bit(n)} r={8} color="sel" label={n.replace('LS_', '')} />)}
      </g>
      <g transform="translate(40 80)">
        {['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'].map((n, i) => <Lamp key={n} x={(i % 2) * 34} y={Math.floor(i / 2) * 36} on={c.bit(n)} r={8} label={n} />)}
      </g>
    </>
  );
};

const elevator: SceneFn = (c) => {
  const y = c.plant?.y ?? 0;
  const floorY = (f: number) => 220 - f * 85;
  const carY = floorY(y);
  return (
    <>
      <rect x={260} y={20} width={120} height={230} className="shaft" />
      {[0, 1, 2].map((f) => (
        <g key={f}>
          <line x1={180} y1={floorY(f) + 26} x2={460} y2={floorY(f) + 26} className="floor" />
          <text x={170} y={floorY(f) + 10} className="sl right">{c.L(`Lantai ${f + 1}`, `Floor ${f + 1}`)}</text>
          <Lamp x={430} y={floorY(f)} on={c.bit(`H_CALL${f + 1}`)} color="amber" r={8} />
          <Lamp x={235} y={floorY(f)} on={c.bit(`LS${f + 1}`)} color="sel" r={5} />
        </g>
      ))}
      <rect x={278} y={carY - 30} width={84} height={56} rx={4} className="car" />
      <line x1={320} y1={20} x2={320} y2={carY - 30} className="cable" />
      <text x={320} y={carY + 4} className="sl">{c.bit('MOTOR_UP') ? '▲' : c.bit('MOTOR_DOWN') ? '▼' : '■'}</text>
    </>
  );
};

/** Sump: water flows in all the time, the drain pump empties it. */
const sumpScene: SceneFn = (c) => {
  const lvl = c.plant?.level ?? 0;
  const pump = c.bit('DRAIN_PUMP');
  return (
    <>
      <path d="M 120 30 H 300 V 44" className="pipe flow" />
      <text x={110} y={34} className="sl right">{c.L('air masuk', 'inflow')}</text>
      <Tank x={250} y={40} w={150} h={190} level={lvl} label={`${Math.round(lvl * 100)} %`}>
        <line x1={250} y1={40 + 190 * 0.15} x2={410} y2={40 + 190 * 0.15} className="mark" /><Lamp x={430} y={40 + 190 * 0.15} on={c.bit('LS_HIGH')} r={8} label="LS_HIGH" />
        <line x1={250} y1={40 + 190 * 0.75} x2={410} y2={40 + 190 * 0.75} className="mark" /><Lamp x={430} y={40 + 190 * 0.75} on={c.bit('LS_LOW')} r={8} label="LS_LOW" />
      </Tank>
      <path d="M 400 215 H 500" className={`pipe ${pump ? 'flow' : ''}`} />
      <Motor x={540} y={200} run={pump} label={c.L('Pompa kuras', 'Drain pump')} t={c.t} />
    </>
  );
};

/** Sliding gate seen from above: the road runs top to bottom, the gate slides to the right. */
const gateScene: SceneFn = (c) => {
  const pos = c.plant?.pos ?? 0, car = c.plant?.car ?? -1;
  const open = c.bit('M_OPEN'), close = c.bit('M_CLOSE');
  const gx = 200 + pos * 230;
  const cy = 6 + Math.max(0, car) * 210;
  return (
    <>
      <rect x={200} y={0} width={240} height={H} className="road" />
      <rect x={150} y={132} width={50} height={10} className="table" />
      <rect x={440} y={132} width={150} height={10} className="table" />
      {car >= 0 && car < 2 && <rect x={270} y={cy} width={100} height={62} rx={10} className="car" />}
      <line x1={200} y1={165} x2={440} y2={165} className={`beam ${c.bit('PHOTO') ? 'on' : ''}`} />
      <rect x={186} y={158} width={14} height={14} rx={2} className="eye" />
      <rect x={gx} y={128} width={240} height={18} rx={3} className={`motor-body ${open || close ? 'on' : ''}`} />
      <text x={gx + 120} y={141} className="sl">{open ? '→' : close ? '←' : ''}</text>
      <g transform="translate(110 22)">
        <Lamp x={0} y={0} on={c.bit('LS_CLOSED')} color="sel" r={8} label="LS_CLOSED" />
        <Lamp x={0} y={52} on={c.bit('LS_OPEN')} color="sel" r={8} label="LS_OPEN" />
      </g>
      <g transform="translate(530 200)">
        <text x={0} y={0} className="big">{c.plant?.cars ?? 0}</text>
        <text x={0} y={22} className="sl">{c.L('mobil lewat', 'cars through')}</text>
      </g>
      <text x={110} y={200} className={`sl ${c.bit('PHOTO') ? 'stop' : ''}`}>{c.bit('PHOTO') ? c.L('Terhalang!', 'Blocked!') : 'PHOTO'}</text>
    </>
  );
};

/** Fallback for user-made and AI programs: every output as a device, chosen from its name. */
const generic: SceneFn = (c) => {
  const outs = c.tags.filter((t) => t.kind === 'output');
  const cols = Math.min(6, Math.max(1, outs.length));
  const cw = (W - 40) / cols;
  return (
    <>
      {outs.slice(0, 18).map((t, i) => {
        const x = 20 + cw * (i % cols) + cw / 2, y = 60 + Math.floor(i / cols) * 90;
        const on = c.bit(t.name);
        if (/^(KM|M\d|MOTOR|MTR|CONV|FAN|PUMP|POMPA)/i.test(t.name)) return <g key={t.id} transform={`translate(${x} ${y + 5}) scale(0.6) translate(${-x} ${-y})`}><Motor x={x} y={y} run={on} label={t.name} t={c.t} /></g>;
        if (/^(V_|VALVE|SOL|Y_)/i.test(t.name)) return <Valve key={t.id} x={x} y={y} open={on} label={t.name} />;
        const color = /RED|MERAH|ALARM|FAULT|TRIP|STOP/i.test(t.name) ? 'stop' : /YELLOW|KUNING|WARN|AMBER/i.test(t.name) ? 'amber' : 'live';
        return <Lamp key={t.id} x={x} y={y} on={on} color={color} label={t.name} />;
      })}
      {outs.length === 0 && <text x={W / 2} y={H / 2} className="sl">{c.L('Belum ada output untuk divisualisasikan', 'No outputs to show yet')}</text>}
    </>
  );
};

const SCENES: Record<string, SceneFn> = {
  dol: motorScene, jog: motorScene, 'star-delta': starDelta, 'fwd-rev': fwdRev, sequential,
  'conveyor-count': conveyor, 'tank-level': tankLevel, 'analog-level': analogLevel, temperature, mixing, filling,
  traffic, parking, 'stair-light': stair, alarm, 'pick-place': pickPlace, elevator, sump: sumpScene, gate: gateScene,
};

export function Scene({ lang, project, sim, plantState, coupling }: { lang: Lang; project: Project; sim: SimState; plantState: unknown; coupling?: Coupling | null }) {
  const names = new Map(project.tags.map((t) => [t.name, t]));
  const ids = new Map(project.tags.map((t) => [t.id, t]));
  // a coupled plant names its signals; the program may call them anything, so look through the wiring first
  const byName = { get: (n: string) => (coupling?.bind[n] ? ids.get(coupling.bind[n]) : undefined) ?? names.get(n) };
  const presets = new Map<string, number>();
  for (const r of project.rungs) for (const o of r.outputs) {
    if (o.kind === 'timer') presets.set(o.tag, o.presetMs);
    if (o.kind === 'counter') presets.set(o.tag, o.preset);
  }
  const c: Ctx = {
    bit: (n) => { const t = byName.get(n); return t ? readBit(sim, t.id) : false; },
    word: (n) => { const t = byName.get(n); return t ? sim.words[t.id] ?? 0 : 0; },
    timer: (n) => { const t = byName.get(n); const s = t && sim.timers[t.id]; return { acc: s?.acc ?? 0, done: !!s?.done, pt: (t && presets.get(t.id)) ?? 0 }; },
    counter: (n) => { const t = byName.get(n); return { cv: (t && sim.counters[t.id]?.cv) ?? 0, pv: (t && presets.get(t.id)) ?? 0 }; },
    plant: (plantState as Record<string, number>) ?? null,
    t: sim.time,
    L: (id, en) => (lang === 'id' ? id : en),
    tags: project.tags,
  };
  // a template scene only if its tags are still there (the user may have renamed things)
  const fn = coupling && plantState ? SCENES[coupling.spec.id] ?? generic
    : project.templateId && SCENES[project.templateId] && hasNames(project, project.templateId) ? SCENES[project.templateId] : generic;
  return <Frame label={project.name}><Defs />{fn(c)}</Frame>;
}

const KEY_TAGS: Record<string, string[]> = {
  dol: ['KM1'], jog: ['KM1'], 'star-delta': ['KM_STAR', 'KM_DELTA'], 'fwd-rev': ['KM_FWD', 'KM_REV'], sequential: ['KM1'],
  'conveyor-count': ['MOTOR', 'SENSOR'], 'tank-level': ['PUMP'], 'analog-level': ['PUMP', 'LEVEL_PCT'], temperature: ['HEATER'],
  mixing: ['V_IN', 'MIXER', 'V_OUT'], filling: ['CONVEYOR', 'V_FILL'], traffic: ['A_RED', 'B_RED'], parking: ['COUNT'],
  'stair-light': ['LAMP'], alarm: ['H_ALARM'], 'pick-place': ['Y_DOWN', 'Y_RIGHT'], elevator: ['MOTOR_UP', 'MOTOR_DOWN'],
};
function hasNames(p: Project, id: string) {
  const names = new Set(p.tags.map((t) => t.name));
  return (KEY_TAGS[id] ?? []).every((n) => names.has(n));
}
