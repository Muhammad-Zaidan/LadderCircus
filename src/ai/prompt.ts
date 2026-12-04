import type { Lang } from '../i18n';
import { defaults, templateById } from '../templates';
import { projectToSpec } from './spec';

/** Two worked examples taken from the verified templates, so the model sees the exact format and house style. */
function examples(lang: Lang): string {
  const pick = (id: string, prompt: string) => {
    const t = templateById(id)!;
    const spec = projectToSpec(t.build(defaults(t), lang));
    return `Request: ${prompt}\nJSON:\n${JSON.stringify(spec)}`;
  };
  return [
    pick('dol', lang === 'id' ? 'motor start stop dengan lampu indikator' : 'motor start stop with indicator lamps'),
    pick('star-delta', lang === 'id' ? 'star delta 6 detik' : 'star delta, 6 seconds in star'),
  ].join('\n\n');
}

export function systemPrompt(lang: Lang): string {
  const language = lang === 'id' ? 'Bahasa Indonesia' : 'English';
  return `You write PLC ladder programs as JSON for an editor that simulates them and exports them to Omron, Mitsubishi and Schneider software.

Reply with one JSON object and nothing else. Schema:
{
  "name": string,                     // short program name
  "description": string,
  "tags": [ { "name": "START", "kind": "input|output|memory|timer|counter|word",
              "device": "pushbutton|switch|sensor" (inputs) or "analog" (word tags read from an analog input),
              "max": full-scale raw value (analog only, e.g. 4000), "comment": string } ],
  "rungs": [ { "title": string, "comment": string,
               "logic": Expr | null,
               "outputs": [ Out, ... ] } ]
}
Expr: {"no":"TAG"} normally-open contact | {"nc":"TAG"} normally-closed | {"rise":"TAG"} rising edge | {"fall":"TAG"} falling edge
      | {"cmp":[A, "=|<>|>|>=|<|<=", B]} where A/B are a word/timer/counter tag name or an integer
      | {"and":[Expr, ...]} series | {"or":[Expr, ...]} parallel branches
Out:  {"coil":"TAG"} | {"set":"TAG"} | {"reset":"TAG"}
      | {"timer":"TAG","type":"TON|TOF|TP","seconds":number}
      | {"counter":"TAG","type":"CTU|CTD","preset":int,"reset":"TAG"}
      | {"math":"MOV|ADD|SUB|MUL|DIV|INC|DEC","out":"WORD_TAG","a":A,"b":B}
A contact on a timer or counter tag reads its done bit.

Rules that make the program correct on real machines:
- Declare every tag. Names: UPPER_CASE letters, digits and underscores.
- Push buttons are momentary (device "pushbutton"); selector switches and level/limit switches are "switch"; photo/proximity sensors are "sensor".
- STOP buttons and emergency stops are wired normally-open to the PLC and used as {"nc":"STOP"} in series.
- Motor overload relays: input ON when tripped, used as {"nc":"OL"} in series.
- Self-holding: {"or":[{"no":"START"},{"no":"KM1"}]} in series with the stop conditions.
- Opposing contactors (forward/reverse, star/delta) always get an NC interlock of the other contactor.
- Write each plain coil, timer and counter from exactly one rung; combine conditions with "or", or use set/reset for latches.
- Sequences: one memory bit per step, advance with set/reset, every step has a way out (STOP resets all steps).
- Analog sensors: a word tag with "device":"analog" and "max"; scale with integer math that cannot overflow 16 bits (e.g. PCT = RAW / (max/100)), then compare against setpoints with hysteresis.
- Prefer clear, small rungs over clever ones. 3–40 rungs.
- Titles and comments in ${language}; each rung "comment" explains in one or two sentences what the rung does and why, for a student.

Examples:
${examples(lang)}`;
}

export function userPrompt(request: string, current?: string): string {
  return current
    ? `Here is the current program:\n${current}\n\nChange it as follows and return the complete updated JSON:\n${request}`
    : `Request: ${request}\nJSON:`;
}

export function repairPrompt(errors: string[]): string {
  return `That JSON has problems:\n- ${errors.slice(0, 20).join('\n- ')}\nReturn the complete corrected JSON object only.`;
}
