# Bounty Board Telegram Notification Bot

A Telegram bot that sends push notifications when new bounties are posted on the [Bounty Board](https://bounty.owockibot.xyz). Users can subscribe, set tag-based filters, and browse open bounties inline.

## Features

- **Subscribe/Unsubscribe**: `/start` to subscribe, `/stop` to unsubscribe
- **Tag-based filtering**: `/filter coding,agents,defi` to only receive alerts for matching bounties
- **Inline bounty browsing**: `/browse` to view open bounties with inline navigation buttons
- **Push alerts**: Automatic notifications when new bounties match your configured filters
- **Persistent storage**: Subscriber data and filters stored in JSON file

## Commands

| Command | Description |
|---------|-------------|
| `/start` | Subscribe to bounty notifications |
| `/stop` | Unsubscribe from notifications |
| `/filter tag1,tag2` | Set tag-based filters for notifications |
| `/filter` | Clear all filters (receive all bounties) |
| `/filters` | View your current filter settings |
| `/browse` | Browse open bounties with inline keyboard |
| `/help` | Show help message |

## Setup

### Prerequisites

- [Bun](https://bun.sh) runtime installed
- A Telegram Bot Token from [@BotFather](https://t.me/BotFather)

### Local Development

1. Clone the repository:
   ```bash
   git clone <repo-url>
   cd sigmaSC-bounty-telegram-notify
   ```

2. Install dependencies:
   ```bash
   bun install
   ```

3. Create your environment file:
   ```bash
   cp .env.example .env
   ```

4. Edit `.env` and add your Telegram bot token:
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11
   POLL_INTERVAL=60000
   ```

5. Start the bot:
   ```bash
   bun start
   ```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather (required) | - |
| `POLL_INTERVAL` | Bounty polling interval in milliseconds | `60000` |

## Deploy to Railway

1. Push the project to a GitHub repository.

2. Go to [Railway](https://railway.app) and create a new project from your repo.

3. Add the environment variable `TELEGRAM_BOT_TOKEN` in the Railway dashboard under Settings > Variables.

4. Railway will auto-detect Bun and run `bun start`. If not, set the start command manually:
   ```
   bun run index.ts
   ```

5. The bot runs as a long-polling process -- no port or domain is needed.

## Deploy to Fly.io

1. Install the [Fly CLI](https://fly.io/docs/hands-on/install-flyctl/).

2. Create a `fly.toml` in the project root:
   ```toml
   app = "bounty-telegram-bot"
   primary_region = "iad"

   [build]
     builder = "paketobuildpacks/builder:base"

   [env]
     POLL_INTERVAL = "60000"
   ```

3. Create a `Dockerfile`:
   ```dockerfile
   FROM oven/bun:1
   WORKDIR /app
   COPY package.json bun.lockb* ./
   RUN bun install --production
   COPY . .
   CMD ["bun", "run", "index.ts"]
   ```

4. Launch the app:
   ```bash
   fly launch
   ```

5. Set the bot token secret:
   ```bash
   fly secrets set TELEGRAM_BOT_TOKEN=your_token_here
   ```

6. Deploy:
   ```bash
   fly deploy
   ```

## API

The bot polls the bounty API at `https://bounty.owockibot.xyz/bounties` on the configured interval. When new bounties are detected (IDs not previously seen), subscribers whose tag filters match the bounty tags, title, or description receive a push notification.

## Architecture

- **Runtime**: Bun
- **Bot framework**: grammY
- **Storage**: Local JSON file (`subscribers.json`)
- **Polling**: `setInterval` fetches bounties and diffs against seen IDs
- **Matching**: Filter tags are checked against bounty tags, title, and description (case-insensitive, partial match)
