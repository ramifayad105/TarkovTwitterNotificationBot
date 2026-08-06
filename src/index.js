const { Client, GatewayIntentBits, EmbedBuilder, Events } = require('discord.js');
const fs = require('fs');
const path = require('path');

// Load environment variables
require('./env-loader');

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

// File to persist channel configs and last tweet ID per guild
const DATA_FILE = path.join(__dirname, '..', 'data.json');

const TWITTER_USERNAME = 'bstategames';

// How often to check for new tweets (in milliseconds)
// Free tier has limited requests, so poll every 10 minutes
const POLL_INTERVAL_MS = 10 * 60_000; // 10 minutes

// --- Data persistence ---

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Error loading data file:', err.message);
  }
  return { guilds: {} };
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

let data = loadData();

// --- Twitter API fetching via RapidAPI (Twitter154) ---

async function fetchLatestTweets() {
  const apiKey = process.env.RAPIDAPI_KEY;
  if (!apiKey) {
    console.error('RAPIDAPI_KEY not set in .env file!');
    return [];
  }

  try {
    const url = `https://twitter154.p.rapidapi.com/user/tweets?username=${TWITTER_USERNAME}&limit=5&include_replies=false&include_pinned=false`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'x-rapidapi-host': 'twitter154.p.rapidapi.com',
        'x-rapidapi-key': apiKey,
      },
    });

    if (!response.ok) {
      console.error(`Twitter API returned status ${response.status}: ${response.statusText}`);
      return [];
    }

    const data = await response.json();

    // The API returns results in a "results" array
    const tweets = data.results || data.tweets || [];
    return tweets;
  } catch (err) {
    console.error('Failed to fetch tweets:', err.message);
    return [];
  }
}

function getTweetLink(tweet) {
  // Build the x.com link from the tweet ID
  const tweetId = tweet.tweet_id || tweet.id || tweet.rest_id;
  if (tweetId) {
    return `https://x.com/${TWITTER_USERNAME}/status/${tweetId}`;
  }
  return tweet.expanded_url || tweet.url || '';
}

function getTweetId(tweet) {
  return tweet.tweet_id || tweet.id || tweet.rest_id || null;
}

function getTweetText(tweet) {
  return tweet.text || tweet.full_text || tweet.content || 'New post from Battlestate Games';
}

function getTweetDate(tweet) {
  if (tweet.creation_date) return new Date(tweet.creation_date);
  if (tweet.created_at) return new Date(tweet.created_at);
  if (tweet.timestamp) return new Date(tweet.timestamp * 1000);
  return new Date();
}

// --- Polling loop ---

async function checkForNewTweets() {
  console.log('Checking for new tweets...');
  const tweets = await fetchLatestTweets();

  if (tweets.length === 0) {
    console.log('No tweets fetched (or API error). Will retry next cycle.');
    return;
  }

  console.log(`Fetched ${tweets.length} tweet(s) from API`);

  // Sort by tweet ID descending (newest first) 
  tweets.sort((a, b) => {
    const idA = BigInt(getTweetId(a) || '0');
    const idB = BigInt(getTweetId(b) || '0');
    return idB > idA ? 1 : idB < idA ? -1 : 0;
  });

  for (const [guildId, guildData] of Object.entries(data.guilds)) {
    if (!guildData.channelId) continue;

    const lastTweetId = guildData.lastTweetId || null;
    const newTweets = [];

    for (const tweet of tweets) {
      const tweetId = getTweetId(tweet);
      if (!tweetId) continue;

      // If we have a last known tweet, only post newer ones
      if (lastTweetId && BigInt(tweetId) <= BigInt(lastTweetId)) {
        break;
      }
      newTweets.push(tweet);
    }

    if (newTweets.length === 0) continue;

    // Post from oldest to newest
    newTweets.reverse();

    const channel = client.channels.cache.get(guildData.channelId);
    if (!channel) {
      console.warn(`Channel ${guildData.channelId} not found for guild ${guildId}`);
      continue;
    }

    for (const tweet of newTweets) {
      const link = getTweetLink(tweet);
      const text = getTweetText(tweet);
      const date = getTweetDate(tweet);

      // Truncate text for embed if too long
      const description = text.length > 280 ? text.substring(0, 277) + '...' : text;

      const embed = new EmbedBuilder()
        .setColor(0x1da1f2)
        .setTitle('New BSG Tweet')
        .setDescription(description)
        .setURL(link)
        .setTimestamp(date)
        .setFooter({ text: `@${TWITTER_USERNAME}` });

      try {
        await channel.send({ content: `🐦 **New tweet from Battlestate Games!**\n${link}`, embeds: [embed] });
        console.log(`Posted tweet ${getTweetId(tweet)} to guild ${guildId}`);
      } catch (err) {
        console.error(`Failed to send to channel in guild ${guildId}:`, err.message);
      }
    }

    // Update last tweet ID to the newest one we just posted
    data.guilds[guildId].lastTweetId = getTweetId(newTweets[newTweets.length - 1]);
    saveData(data);
  }
}

// --- Bot events ---

client.once(Events.ClientReady, () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log(`Serving ${client.guilds.cache.size} guild(s)`);
  console.log(`Polling every ${POLL_INTERVAL_MS / 60000} minutes`);

  // Start polling
  checkForNewTweets();
  setInterval(checkForNewTweets, POLL_INTERVAL_MS);
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'setchannel') {
    if (!interaction.memberPermissions?.has('ManageGuild')) {
      return interaction.reply({
        content: '❌ You need the **Manage Server** permission to use this command.',
        ephemeral: true,
      });
    }

    const channel = interaction.options.getChannel('channel');

    if (!data.guilds[interaction.guildId]) {
      data.guilds[interaction.guildId] = {};
    }

    data.guilds[interaction.guildId].channelId = channel.id;
    saveData(data);

    return interaction.reply({
      content: `✅ BSG tweet notifications will be posted in <#${channel.id}>`,
      ephemeral: true,
    });
  }

  if (interaction.commandName === 'removechannel') {
    if (!interaction.memberPermissions?.has('ManageGuild')) {
      return interaction.reply({
        content: '❌ You need the **Manage Server** permission to use this command.',
        ephemeral: true,
      });
    }

    if (data.guilds[interaction.guildId]) {
      delete data.guilds[interaction.guildId].channelId;
      saveData(data);
    }

    return interaction.reply({
      content: '✅ BSG tweet notifications have been disabled for this server.',
      ephemeral: true,
    });
  }

  if (interaction.commandName === 'status') {
    const guildData = data.guilds[interaction.guildId];
    if (guildData?.channelId) {
      return interaction.reply({
        content: `📡 Currently posting BSG tweets to <#${guildData.channelId}>`,
        ephemeral: true,
      });
    }
    return interaction.reply({
      content: '⚠️ No channel configured. Use `/setchannel` to set one up.',
      ephemeral: true,
    });
  }
});

client.login(process.env.DISCORD_TOKEN);
