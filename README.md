# Tarkov Twitter Notification Bot

A Discord bot that monitors Battlestate Games' Twitter/X account (@bstategames) and automatically posts new tweets to a configured channel in your server.

## Features

- Polls BSG's Twitter every 10 minutes for new posts
- Posts tweet content + direct link as a Discord embed
- Supports multiple servers (each server picks its own notification channel)
- Slash commands for easy configuration
- Persists config across restarts

## Commands

| Command | Description |
|---------|-------------|
| `/setchannel #channel` | Set the channel where BSG tweet notifications get posted |
| `/removechannel` | Stop notifications in this server |
| `/status` | Check which channel is currently configured |

## Setup

1. Create a Discord Application at https://discord.com/developers/applications
2. Create a bot, copy the token
3. Get a free API key from [RapidAPI - Twitter154](https://rapidapi.com/datahungrybeast/api/twitter154)
4. Clone this repo and create a `.env` file:
   ```
   DISCORD_TOKEN=your_discord_bot_token
   CLIENT_ID=your_application_client_id
   RAPIDAPI_KEY=your_rapidapi_key
   ```
5. Install dependencies and register commands:
   ```
   npm install
   npm run register
   ```
6. Start the bot:
   ```
   npm start
   ```
7. Invite the bot to your server with `bot` + `applications.commands` scopes and `Send Messages` + `Embed Links` permissions.

## Tech Stack

- Node.js
- discord.js v14
- RapidAPI (Twitter154) for fetching tweets
