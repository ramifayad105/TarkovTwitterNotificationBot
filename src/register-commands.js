const { REST, Routes, SlashCommandBuilder, ChannelType } = require('discord.js');
require('./env-loader');

const commands = [
  new SlashCommandBuilder()
    .setName('setchannel')
    .setDescription('Set the channel where BSG tweet notifications will be posted')
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('The channel to post notifications in')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName('removechannel')
    .setDescription('Stop posting BSG tweet notifications in this server'),
  new SlashCommandBuilder()
    .setName('status')
    .setDescription('Check the current notification channel configuration'),
].map((cmd) => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    console.log('Registering slash commands...');
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
    console.log('Slash commands registered successfully!');
  } catch (error) {
    console.error('Error registering commands:', error);
  }
})();
