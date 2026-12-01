/**
 * Время в 24-часовом формате независимо от локали браузера: маска ЧЧ:ММ для текстового поля.
 * `text` — что показать в поле, `value` — готовое «HH:MM», когда введено полностью и без ошибок.
 */
export function maskTime(raw: string): { text: string; value: string | null } {
  let digits: string;
  if (raw.includes(":")) {
    const [hours = "", minutes = ""] = raw.split(":");
    const h = hours.replace(/\D/g, "").slice(0, 2);
    const m = minutes.replace(/\D/g, "").slice(0, 2);
    digits = (h.length === 1 && m ? `0${h}` : h) + m;
  } else {
    digits = raw.replace(/\D/g, "");
  }
  digits = digits.slice(0, 4);
  const text = digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
  const valid = digits.length === 4 && Number(digits.slice(0, 2)) < 24 && Number(digits.slice(2)) < 60;
  return { text, value: valid ? text : null };
}
