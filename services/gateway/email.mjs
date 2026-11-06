// Sends account emails (verify address, reset password) through Resend (https://resend.com).
//
// .env:  RESEND_API_KEY=re_...      EMAIL_FROM="Bibliogram <no-reply@your-domain>"
// Without a key (local development) nothing is sent: the email, link included, is printed in the gateway's log.
const NO_EMAIL_DOMAIN = "legacy.bibliogram.invalid";

export async function sendEmail({ to, subject, text }) {
  if (!to || to.endsWith(`@${NO_EMAIL_DOMAIN}`)) return; // placeholder address of an old account: nowhere to send
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`\n📧 Email (not sent: RESEND_API_KEY is not set)\n   To: ${to}\n   Subject: ${subject}\n\n${text}\n`);
    return;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM || "Bibliogram <onboarding@resend.dev>", to: [to], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`⚠️  Email to ${to} failed: ${res.status} ${await res.text()}`);
  } catch (err) {
    console.error(`⚠️  Email to ${to} failed: ${err.message}`);
  }
}
