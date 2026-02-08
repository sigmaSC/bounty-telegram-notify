import { Bot, InlineKeyboard, Context } from "grammy";
import { readFileSync, writeFileSync, existsSync } from "fs";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error("TELEGRAM_BOT_TOKEN is required. Set it in .env or environment.");
  process.exit(1);
}

const POLL_INTERVAL = parseInt(process.env.POLL_INTERVAL || "60000", 10);
const BOUNTY_API = "https://bounty.owockibot.xyz";
const SUBSCRIBERS_FILE = "./subscribers.json";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Bounty {
  id: string;
  title: string;
  description: string;
  reward: string;
  tags: string[];
  status: string;
}

interface Subscriber {
  chatId: number;
  username: string;
  filters: string[];          // tag filters (lowercase)
  subscribedAt: string;       // ISO date
}

interface SubscribersData {
  subscribers: Subscriber[];
  seenBountyIds: string[];    // bounty IDs we have already notified about
}

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

function loadSubscribers(): SubscribersData {
  if (!existsSync(SUBSCRIBERS_FILE)) {
    return { subscribers: [], seenBountyIds: [] };
  }
  try {
    const raw = readFileSync(SUBSCRIBERS_FILE, "utf-8");
    return JSON.parse(raw) as SubscribersData;
  } catch {
    return { subscribers: [], seenBountyIds: [] };
  }
}

function saveSubscribers(data: SubscribersData): void {
  writeFileSync(SUBSCRIBERS_FILE, JSON.stringify(data, null, 2), "utf-8");
}

// ---------------------------------------------------------------------------
// Bounty API
// ---------------------------------------------------------------------------

const ACTIVE_STATUSES = ["open", "claimed", "submitted"];

async function fetchBounties(): Promise<Bounty[]> {
  try {
    const res = await fetch(`${BOUNTY_API}/bounties`);
    if (!res.ok) throw new Error(`API responded ${res.status}`);
    const bounties = (await res.json()) as Bounty[];
    return bounties;
  } catch (err) {
    console.error("Failed to fetch bounties:", err);
    return [];
  }
}

async function fetchOpenBounties(): Promise<Bounty[]> {
  const all = await fetchBounties();
  return all.filter((b) => ACTIVE_STATUSES.includes(b.status));
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatReward(raw: string): string {
  const num = parseFloat(raw);
  if (isNaN(num)) return raw;
  // If the value looks like micro-units (>= 1 000 000), convert
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)} USDC`;
  return `${num} USDC`;
}

function bountyMessage(b: Bounty): string {
  const reward = formatReward(b.reward);
  const tags = b.tags.length > 0 ? b.tags.join(", ") : "none";
  const desc =
    b.description.length > 200
      ? b.description.substring(0, 200) + "..."
      : b.description;
  return [
    `<b>${escapeHtml(b.title)}</b>`,
    ``,
    `${escapeHtml(desc)}`,
    ``,
    `Reward: <b>${escapeHtml(reward)}</b>`,
    `Tags: <i>${escapeHtml(tags)}</i>`,
    `Status: ${escapeHtml(b.status)}`,
    `ID: <code>${escapeHtml(b.id)}</code>`,
  ].join("\n");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------------------
// Bot setup
// ---------------------------------------------------------------------------

const bot = new Bot(BOT_TOKEN);

// /start - subscribe
bot.command("start", async (ctx: Context) => {
  const data = loadSubscribers();
  const chatId = ctx.chat!.id;
  const existing = data.subscribers.find((s) => s.chatId === chatId);

  if (existing) {
    await ctx.reply(
      "You are already subscribed! Use /filter to set tag filters or /browse to see open bounties.\n\nCommands:\n/filter tag1,tag2 - Set tag filters\n/filters - View current filters\n/browse - Browse open bounties\n/stop - Unsubscribe"
    );
    return;
  }

  data.subscribers.push({
    chatId,
    username: ctx.from?.username || ctx.from?.first_name || "unknown",
    filters: [],
    subscribedAt: new Date().toISOString(),
  });
  saveSubscribers(data);

  await ctx.reply(
    "Subscribed to bounty notifications!\n\nYou will receive alerts for all new bounties. Use /filter to narrow by tags.\n\nCommands:\n/filter tag1,tag2 - Set tag filters\n/filters - View current filters\n/browse - Browse open bounties\n/stop - Unsubscribe"
  );
});

// /stop - unsubscribe
bot.command("stop", async (ctx: Context) => {
  const data = loadSubscribers();
  const chatId = ctx.chat!.id;
  const idx = data.subscribers.findIndex((s) => s.chatId === chatId);

  if (idx === -1) {
    await ctx.reply("You are not subscribed. Use /start to subscribe.");
    return;
  }

  data.subscribers.splice(idx, 1);
  saveSubscribers(data);
  await ctx.reply("Unsubscribed. You will no longer receive bounty notifications. Use /start to re-subscribe.");
});

// /filter tag1,tag2 - set tag-based filters
bot.command("filter", async (ctx: Context) => {
  const data = loadSubscribers();
  const chatId = ctx.chat!.id;
  const sub = data.subscribers.find((s) => s.chatId === chatId);

  if (!sub) {
    await ctx.reply("You are not subscribed yet. Use /start first.");
    return;
  }

  const text = ctx.message?.text || "";
  const args = text.replace(/^\/filter\s*/i, "").trim();

  if (!args) {
    // Clear filters
    sub.filters = [];
    saveSubscribers(data);
    await ctx.reply(
      "Filters cleared. You will now receive notifications for all new bounties.\n\nUsage: /filter coding,agents,defi"
    );
    return;
  }

  const tags = args
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0);

  if (tags.length === 0) {
    await ctx.reply("Please provide comma-separated tags. Example: /filter coding,agents,defi");
    return;
  }

  sub.filters = tags;
  saveSubscribers(data);
  await ctx.reply(
    `Filters updated! You will receive notifications for bounties matching: ${tags.join(", ")}\n\nUse /filter (with no arguments) to clear filters.`
  );
});

// /filters - show current filters
bot.command("filters", async (ctx: Context) => {
  const data = loadSubscribers();
  const chatId = ctx.chat!.id;
  const sub = data.subscribers.find((s) => s.chatId === chatId);

  if (!sub) {
    await ctx.reply("You are not subscribed yet. Use /start first.");
    return;
  }

  if (sub.filters.length === 0) {
    await ctx.reply("No filters set. You will receive all bounty notifications.\n\nUse /filter tag1,tag2 to set filters.");
  } else {
    await ctx.reply(`Your current filters: ${sub.filters.join(", ")}\n\nUse /filter tag1,tag2 to change or /filter to clear.`);
  }
});

// /browse - show open bounties with inline keyboard
bot.command("browse", async (ctx: Context) => {
  const bounties = await fetchOpenBounties();

  if (bounties.length === 0) {
    await ctx.reply("No open bounties found at the moment. Check back later!");
    return;
  }

  // Show the first bounty with navigation
  await sendBountyPage(ctx, bounties, 0);
});

// Handle callback queries for inline browsing
bot.on("callback_query:data", async (ctx) => {
  const data = ctx.callbackQuery.data;

  if (data.startsWith("browse:")) {
    const pageIndex = parseInt(data.split(":")[1], 10);
    const bounties = await fetchOpenBounties();

    if (bounties.length === 0) {
      await ctx.answerCallbackQuery({ text: "No open bounties found." });
      return;
    }

    const safeIndex = Math.max(0, Math.min(pageIndex, bounties.length - 1));

    try {
      await ctx.editMessageText(bountyMessage(bounties[safeIndex]), {
        parse_mode: "HTML",
        reply_markup: buildBrowseKeyboard(safeIndex, bounties.length),
      });
    } catch {
      // Message unchanged, ignore
    }
    await ctx.answerCallbackQuery();
    return;
  }

  if (data === "noop") {
    await ctx.answerCallbackQuery();
    return;
  }

  await ctx.answerCallbackQuery({ text: "Unknown action." });
});

// ---------------------------------------------------------------------------
// Inline keyboard builder
// ---------------------------------------------------------------------------

function buildBrowseKeyboard(currentIndex: number, total: number): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  // Navigation row
  if (currentIndex > 0) {
    keyboard.text("< Prev", `browse:${currentIndex - 1}`);
  }

  keyboard.text(`${currentIndex + 1} / ${total}`, "noop");

  if (currentIndex < total - 1) {
    keyboard.text("Next >", `browse:${currentIndex + 1}`);
  }

  // Link row
  keyboard.row();
  keyboard.url("View on Bounty Board", "https://bounty.owockibot.xyz");

  return keyboard;
}

async function sendBountyPage(ctx: Context, bounties: Bounty[], index: number): Promise<void> {
  const bounty = bounties[index];
  await ctx.reply(bountyMessage(bounty), {
    parse_mode: "HTML",
    reply_markup: buildBrowseKeyboard(index, bounties.length),
  });
}

// /help
bot.command("help", async (ctx: Context) => {
  await ctx.reply(
    [
      "<b>Bounty Notification Bot</b>",
      "",
      "Commands:",
      "/start - Subscribe to bounty notifications",
      "/stop - Unsubscribe from notifications",
      "/filter tag1,tag2 - Set tag-based filters",
      "/filters - View your current filters",
      "/browse - Browse open bounties inline",
      "/help - Show this help message",
      "",
      "When new bounties appear that match your filters, you will receive a push notification automatically.",
      "",
      `Polling interval: ${POLL_INTERVAL / 1000}s`,
    ].join("\n"),
    { parse_mode: "HTML" }
  );
});

// ---------------------------------------------------------------------------
// Bounty polling & notification engine
// ---------------------------------------------------------------------------

function bountyMatchesFilters(bounty: Bounty, filters: string[]): boolean {
  // No filters = match everything
  if (filters.length === 0) return true;

  const bountyTags = bounty.tags.map((t) => t.toLowerCase());
  const bountyTitle = bounty.title.toLowerCase();
  const bountyDesc = bounty.description.toLowerCase();

  // Match if ANY filter tag appears in bounty tags, title, or description
  return filters.some(
    (f) =>
      bountyTags.includes(f) ||
      bountyTags.some((bt) => bt.includes(f)) ||
      bountyTitle.includes(f) ||
      bountyDesc.includes(f)
  );
}

async function pollForNewBounties(): Promise<void> {
  try {
    const bounties = await fetchBounties();
    if (bounties.length === 0) return;

    const data = loadSubscribers();
    if (data.subscribers.length === 0) return;

    // Find new bounties we haven't seen before
    const newBounties = bounties.filter((b) => !data.seenBountyIds.includes(b.id));

    if (newBounties.length === 0) return;

    console.log(`Found ${newBounties.length} new bounties, notifying subscribers...`);

    // Notify each subscriber about matching new bounties
    for (const subscriber of data.subscribers) {
      const matching = newBounties.filter((b) =>
        bountyMatchesFilters(b, subscriber.filters)
      );

      for (const bounty of matching) {
        const msg = [
          "New Bounty Alert!",
          "",
          bountyMessage(bounty),
        ].join("\n");

        const keyboard = new InlineKeyboard().url(
          "View on Bounty Board",
          "https://bounty.owockibot.xyz"
        );

        try {
          await bot.api.sendMessage(subscriber.chatId, msg, {
            parse_mode: "HTML",
            reply_markup: keyboard,
          });
        } catch (err: any) {
          console.error(
            `Failed to notify chat ${subscriber.chatId}:`,
            err.message || err
          );
          // If the user blocked the bot or chat is gone, remove them
          if (
            err?.error_code === 403 ||
            err?.description?.includes("bot was blocked") ||
            err?.description?.includes("chat not found")
          ) {
            console.log(`Removing inactive subscriber ${subscriber.chatId}`);
            const idx = data.subscribers.findIndex(
              (s) => s.chatId === subscriber.chatId
            );
            if (idx !== -1) data.subscribers.splice(idx, 1);
          }
        }
      }
    }

    // Mark all current bounties as seen (not just new ones, to handle initial load)
    data.seenBountyIds = bounties.map((b) => b.id);
    saveSubscribers(data);
  } catch (err) {
    console.error("Poll error:", err);
  }
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

async function main() {
  console.log("Starting Bounty Telegram Notification Bot...");
  console.log(`Poll interval: ${POLL_INTERVAL}ms`);
  console.log(`API endpoint: ${BOUNTY_API}/bounties`);

  // Initialize seen bounty IDs on first run so we don't flood users
  const data = loadSubscribers();
  if (data.seenBountyIds.length === 0) {
    console.log("First run: loading existing bounties to avoid initial flood...");
    const existingBounties = await fetchBounties();
    data.seenBountyIds = existingBounties.map((b) => b.id);
    saveSubscribers(data);
    console.log(`Marked ${existingBounties.length} existing bounties as seen.`);
  }

  // Start polling for new bounties
  setInterval(pollForNewBounties, POLL_INTERVAL);
  console.log("Bounty polling started.");

  // Start the bot (long polling)
  bot.start({
    onStart: (botInfo) => {
      console.log(`Bot @${botInfo.username} is running!`);
    },
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
