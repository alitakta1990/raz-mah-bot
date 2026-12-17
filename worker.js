const BOT_USERNAME = "Raz_mah_bot";
const SUPPORT = "raz_maah";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response("Raz Mah Bot is running 🌙");
    }

    // Secure webhook setup page
    if (url.pathname === "/setup") {
      return new Response(`<!doctype html>
<html lang="fa" dir="rtl">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ثبت وب‌هوک راز ماه</title>
<body style="font-family:sans-serif;max-width:420px;margin:50px auto;padding:20px">
<h3>ثبت وب‌هوک ربات راز ماه</h3>
<p>رمز WEBHOOK_SECRET را وارد کن:</p>
<input id="secret" type="password" placeholder="رمز وب‌هوک"
style="width:100%;padding:12px;box-sizing:border-box">
<button onclick="setup()" style="margin-top:12px;padding:12px;width:100%">
ثبت وب‌هوک
</button>
<pre id="result" style="white-space:pre-wrap"></pre>
<script>
async function setup() {
  const secret = document.getElementById("secret").value;
  const result = document.getElementById("result");
  if (!secret) {
    result.textContent = "رمز را وارد کن.";
    return;
  }
  result.textContent = "در حال ثبت...";
  try {
    const response = await fetch("/set-webhook", {
      method: "POST",
      headers: { "X-Setup-Secret": secret }
    });
    const data = await response.json();
    result.textContent = JSON.stringify(data, null, 2);
  } catch (e) {
    result.textContent = "خطا در اتصال";
  }
}
</script>
</body>
</html>`, {
        headers: { "Content-Type": "text/html; charset=utf-8" }
      });
    }

    // Register Telegram webhook
    if (url.pathname === "/set-webhook") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }

      const setupSecret = request.headers.get("X-Setup-Secret");

      if (!env.WEBHOOK_SECRET || setupSecret !== env.WEBHOOK_SECRET) {
        return new Response("Unauthorized", { status: 401 });
      }

      const result = await telegram(env, "setWebhook", {
        url: `${url.origin}/webhook`,
        secret_token: env.WEBHOOK_SECRET,
        allowed_updates: ["message", "callback_query"]
      });

      return Response.json(result);
    }

    // Receive Telegram updates
    if (url.pathname === "/webhook") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }

      const secret = request.headers.get(
        "X-Telegram-Bot-Api-Secret-Token"
      );

      if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) {
        return new Response("Unauthorized", { status: 401 });
      }

      try {
        const update = await request.json();

        if (update.message) {
          await handleMessage(update.message, env);
        }

        if (update.callback_query) {
          await handleCallback(update.callback_query, env);
        }

        return new Response("OK");
      } catch (error) {
        console.error("Webhook error:", error);
        return new Response("Error", { status: 500 });
      }
    }

    return new Response("Not Found", { status: 404 });
  }
};

// Telegram API helper
async function telegram(env, method, data) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    }
  );

  const result = await response.json();

  if (!result.ok) {
    console.error("Telegram API error:", result);
  }

  return result;
}

// Create D1 tables
async function setupDB(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS users (
      telegram_id TEXT PRIMARY KEY,
      first_name TEXT,
      ref_code TEXT UNIQUE,
      referred_by TEXT,
      referrals_count INTEGER DEFAULT 0,
      is_gold INTEGER DEFAULT 0
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS referrals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inviter_id TEXT NOT NULL,
      invited_id TEXT UNIQUE NOT NULL
    )
  `).run();
}

// Get user
async function getUser(id, env) {
  return await env.DB.prepare(
    "SELECT * FROM users WHERE telegram_id = ?"
  ).bind(String(id)).first();
}

// Create user
async function createUser(id, name, env) {
  const code = crypto.randomUUID().replace(/-/g, "").slice(0, 12);

  await env.DB.prepare(`
    INSERT OR IGNORE INTO users (telegram_id, first_name, ref_code)
    VALUES (?, ?, ?)
  `).bind(String(id), name, code).run();

  return getUser(id, env);
}

// Handle messages
async function handleMessage(msg, env) {
  if (!msg.from || !msg.chat) return;

  const id = String(msg.from.id);
  const name = msg.from.first_name || "دوست عزیز";
  const text = msg.text || "";

  await setupDB(env);

  let user = await getUser(id, env);

  // New user and referral processing
  if (!user) {
    user = await createUser(id, name, env);

    const payload = text.split(" ")[1] || "";

    if (payload.startsWith("ref_")) {
      const refCode = payload.slice(4);

      const inviter = await env.DB.prepare(
        "SELECT telegram_id FROM users WHERE ref_code = ?"
      ).bind(refCode).first();

      if (inviter && inviter.telegram_id !== id) {
        await env.DB.prepare(`
          INSERT OR IGNORE INTO referrals (inviter_id, invited_id)
          VALUES (?, ?)
        `).bind(inviter.telegram_id, id).run();

        await env.DB.prepare(`
          UPDATE users
          SET referrals_count = (
            SELECT COUNT(*) FROM referrals
            WHERE inviter_id = ?
          )
          WHERE telegram_id = ?
        `).bind(inviter.telegram_id, inviter.telegram_id).run();

        await env.DB.prepare(`
          UPDATE users
          SET is_gold = CASE WHEN referrals_count >= 10 THEN 1 ELSE 0 END
          WHERE telegram_id = ?
        `).bind(inviter.telegram_id).run();
      }
    }
  }

  // /start
  if (text.startsWith("/start")) {
    user = await getUser(id, env);

    await telegram(env, "sendMessage", {
      chat_id: msg.chat.id,
      text: `🌙 به ربات راز ماه خوش آمدی ${name}!\n\nبرای شروع یکی از گزینه‌های زیر را انتخاب کن.`,
      reply_markup: {
        keyboard: [
          [{ text: "🔮 فال روزانه رایگان" }],
          [{ text: "💬 ارتباط با پشتیبان" }],
          [{ text: "🔮 دریافت خدمات فال و سرکتاب(دعای رحمانی)" }],
          [{ text: "🎁 هدایای ویژه" }]
        ],
        resize_keyboard: true
      }
    });

    return;
  }

  // Daily fortune
  if (text === "🔮 فال روزانه رایگان") {
    await telegram(env, "sendMessage", {
      chat_id: msg.chat.id,
      text: "🌙 نوع فال روزانه‌ات را انتخاب کن:",
      reply_markup: {
        inline_keyboard: [
          [{ text: "❤️ روابط", callback_data: "love" }],
          [{ text: "💼 موفقیت شغلی", callback_data: "career" }],
          [{ text: "🧘 مسیر معنوی", callback_data: "spiritual" }]
        ]
      }
    });

    return;
  }

  // Support and fortune services
  if (
    text === "💬 ارتباط با پشتیبان" ||
    text === "🔮 دریافت خدمات فال و سرکتاب(دعای رحمانی)"
  ) {
    await telegram(env, "sendMessage", {
      chat_id: msg.chat.id,
      text: `برای ارتباط با پشتیبان و دریافت خدمات فال و سرکتاب(دعای رحمانی)\n\n@${SUPPORT}`
    });

    return;
  }

  // Gifts and invite link
  if (text === "🎁 هدایای ویژه") {
    user = await getUser(id, env);

    const inviteLink =
      `https://t.me/${BOT_USERNAME}?start=ref_${user.ref_code}`;

    await telegram(env, "sendMessage", {
      chat_id: msg.chat.id,
      text:
`🎉 تبریک! شما وارد بخش هدایا شدید!

آماده‌ای سطح خود را ارتقا بدهی؟ فقط چند قدم تا رسیدن به سطح طلایی فاصله داری!

🚀 چگونه به سطح طلایی برسیم؟ کافی است ۱۰ نفر را از طریق لینک زیر به این ربات دعوت کنی. به محض رسیدن به هدف، یکی از جوایز زیر به انتخاب خودت در اختیارت قرار می‌گیرد:

💰 هدایای نقدی
📚 هدایای معنوی

🔗 لینک دعوت اختصاصی شما:

${inviteLink}

👥 تعداد دعوت‌های ثبت‌شده: ${user.referrals_count}/10
🏆 وضعیت: ${user.is_gold ? "طلایی" : "در انتظار ارتقا"}

⚡️ همین حالا شروع کن و جایزه‌ات را تصاحب کن!`
    });

    return;
  }
}

// Handle fortune callback
async function handleCallback(query, env) {
  if (!query.message || !query.from) return;

  const chatId = query.message.chat.id;

  const answers = {
    love: {
      title: "❤️ روابط",
      text: "در روابط، آرامش و گفت‌وگوی صادقانه را در اولویت قرار بده. امروز فرصت خوبی برای روشن‌کردن یک سوءتفاهم است."
    },
    career: {
      title: "💼 موفقیت شغلی",
      text: "امروز روی یک هدف مشخص تمرکز کن. پیشرفت‌های کوچک و پیوسته می‌توانند مسیر تازه‌ای پیش رویت بگذارند."
    },
    spiritual: {
      title: "🧘 مسیر معنوی",
      text: "کمی برای آرامش و شناخت خواسته‌های خودت وقت بگذار. به خواسته‌های خودت توجه کن و با عجله تصمیم نگیر."
    }
  };

  const answer = answers[query.data];

  if (answer) {
    await telegram(env, "sendMessage", {
      chat_id: chatId,
      text: `${answer.title}\n\n${answer.text}\n\n🌙 این فال صرفاً برای سرگرمی و تأمل است.`
    });
  }

  await telegram(env, "answerCallbackQuery", {
    callback_query_id: query.id
  });
}
