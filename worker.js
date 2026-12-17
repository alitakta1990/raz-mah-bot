
const BOT_USERNAME = "Raz_mah_bot";
const SUPPORT = "raz_maah";

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("Raz Mah Bot is running 🌙");
    }

    const update = await request.json();

    if (update.message) {
      await handleMessage(update.message, env);
    }

    if (update.callback_query) {
      await handleCallback(update.callback_query, env);
    }

    return new Response("OK");
  }
};

async function telegram(env, method, data) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    }
  );
  return response.json();
}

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

async function handleMessage(msg, env) {
  const id = String(msg.from.id);
  const name = msg.from.first_name || "دوست عزیز";
  const text = msg.text || "";

  await setupDB(env);

  let user = await env.DB.prepare(
    "SELECT * FROM users WHERE telegram_id = ?"
  ).bind(id).first();

  if (!user) {
    const code = crypto.randomUUID().replace(/-/g, "").slice(0, 12);

    await env.DB.prepare(`
      INSERT INTO users (telegram_id, first_name, ref_code)
      VALUES (?, ?, ?)
    `).bind(id, name, code).run();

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

  if (text.startsWith("/start")) {
    user = await env.DB.prepare(
      "SELECT * FROM users WHERE telegram_id = ?"
    ).bind(id).first();

    const keyboard = {
      keyboard: [
        [{ text: "🔮 فال روزانه رایگان" }],
        [{ text: "💬 ارتباط با پشتیبان" }],
        [{ text: "✨ دریافت فال اختصاصی" }],
        [{ text: "🎁 هدایای ویژه" }]
      ],
      resize_keyboard: true
    };

    await telegram(env, "sendMessage", {
      chat_id: id,
      text: `🌙 به ربات راز ماه خوش آمدی ${name}!\n\nبرای شروع یکی از گزینه‌های زیر را انتخاب کن.`,
      reply_markup: keyboard
    });
    return;
  }

  if (text === "🔮 فال روزانه رایگان") {
    await telegram(env, "sendMessage", {
      chat_id: id,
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

  if (text === "💬 ارتباط با پشتیبان" ||
      text === "✨ دریافت فال اختصاصی") {
    await telegram(env, "sendMessage", {
      chat_id: id,
      text: `برای ارتباط با پشتیبان و دریافت فال اختصاصی:\n\n@${SUPPORT}`
    });
    return;
  }

  if (text === "🎁 هدایای ویژه") {
    user = await env.DB.prepare(
      "SELECT * FROM users WHERE telegram_id = ?"
    ).bind(id).first();

    const inviteLink =
      `https://t.me/${BOT_USERNAME}?start=ref_${user.ref_code}`;

    await telegram(env, "sendMessage", {
      chat_id: id,
      text:
`🎉 تبریک! شما وارد بخش هدایا شدید!

آماده‌ای سطح خود را ارتقا بدهی؟ فقط چند قدم تا رسیدن به سطح طلایی فاصله داری!

🚀 چگونه به سطح طلایی برسیم؟ کافی است ۱۰ نفر را از طریق لینک زیر به این ربات دعوت کنی.

💰 هدایای نقدی
📚 هدایای معنوی

🔗 لینک دعوت اختصاصی شما:

${inviteLink}

👥 تعداد دعوت‌های ثبت‌شده: ${user.referrals_count}/10
🏆 وضعیت: ${user.is_gold ? "طلایی" : "در انتظار ارتقا"}

⚡️ همین حالا شروع کن و جایزه‌ات را تصاحب کن!`
    });
  }
}

async function handleCallback(query, env) {
  const id = query.message.chat.id;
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
      text: "کمی برای آرامش و شناخت خواسته‌های خودت وقت بگذار. به ندای درونت توجه کن و با عجله تصمیم نگیر."
    }
  };

  const answer = answers[query.data];

  if (answer) {
    await telegram(env, "sendMessage", {
      chat_id: id,
      text: `${answer.title}\n\n${answer.text}\n\n🌙 این فال صرفاً برای سرگرمی و تأمل است.`
    });
  }

  await telegram(env, "answerCallbackQuery", {
    callback_query_id: query.id
  });
}
