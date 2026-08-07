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

const TWITTER_USERNAME = 'tarkov';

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

// --- Twitter API fetching via TwitterAPI.io ---

async function fetchLatestTweets() {
  const apiKey = process.env.TWITTER_API_KEY;
  if (!apiKey) {
    console.error('TWITTER_API_KEY not set in .env file!');
    return [];
  }

  console.log(`Using API key: ${apiKey.substring(0, 5)}...`);

  try {
    const url = `https://api.twitterapi.io/twitter/user/last_tweets?userName=${TWITTER_USERNAME}&includeReplies=false`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey,
      },
    });

    if (!response.ok) {
      const body = await response.text();
      console.error(`TwitterAPI.io returned status ${response.status}: ${response.statusText}`);
      console.error(`Response body: ${body.substring(0, 200)}`);
      return [];
    }

    const responseData = await response.json();
    console.log(`API status: ${responseData.status}`);
    console.log(`data type: ${typeof responseData.data}, keys: ${responseData.data ? Object.keys(responseData.data).join(', ') : 'null'}`);
    
    // Find tweets array - could be in different places
    let tweets = [];
    if (Array.isArray(responseData.data)) {
      tweets = responseData.data;
    } else if (Array.isArray(responseData.tweets)) {
      tweets = responseData.tweets;
    } else if (responseData.data?.tweets && Array.isArray(responseData.data.tweets)) {
      tweets = responseData.data.tweets;
    } else if (responseData.data?.data && Array.isArray(responseData.data.data)) {
      tweets = responseData.data.data;
    }
    
    return tweets;
  } catch (err) {
    console.error('Failed to fetch tweets:', err.message);
    console.error('Error details:', err.stack || err);
    return [];
  }
}

function getTweetLink(tweet) {
  if (tweet.url) return tweet.url;
  const tweetId = tweet.id;
  if (tweetId) {
    return `https://x.com/${TWITTER_USERNAME}/status/${tweetId}`;
  }
  return '';
}

function getTweetId(tweet) {
  return tweet.id || null;
}

function getTweetText(tweet) {
  return tweet.text || 'New post from Tarkov';
}

function getTweetDate(tweet) {
  if (tweet.createdAt) return new Date(tweet.createdAt);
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
        .setTitle('New Tarkov Tweet')
        .setDescription(description)
        .setURL(link)
        .setTimestamp(date)
        .setFooter({ text: `@${TWITTER_USERNAME}` });

      try {
        await channel.send({ content: `🐦 **New tweet from Tarkov!**\n${link}`, embeds: [embed] });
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

    await interaction.reply({
      content: `✅ Tarkov tweet notifications will be posted in <#${channel.id}>`,
      ephemeral: true,
    });

    // Check for tweets immediately
    checkForNewTweets();
    return;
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
