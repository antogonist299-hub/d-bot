const { Telegraf } = require('telegraf');
const { execFile } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const bot = new Telegraf(process.env.BOT_TOKEN);

const isWin = process.platform === 'win32';
const ytDlpPath = isWin ? path.join(__dirname, 'yt-dlp.exe') : 'yt-dlp';

// Захист від спецсимволів у ніку автора, щоб не ламалась HTML-розмітка Telegram
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

bot.start((ctx) => {
  ctx.reply('Кидай посилання на TikTok, Reels, YouTube Shorts або SoundCloud.');
});

bot.on('text', async (ctx) => {
  const url = ctx.message.text.trim();

  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return ctx.reply('Надішли коректне посилання.');
  }

  const statusMsg = await ctx.reply('⏳ Завантажую...');
  const fileName = `video_${Date.now()}.mp4`;
  const filePath = path.join(__dirname, fileName);

  const args = [
    '-f', 'bestvideo[ext=mp4][filesize<45M]+bestaudio[ext=m4a]/best[ext=mp4][filesize<50M]/best',
    '--merge-output-format', 'mp4',
    '-o', filePath,
    '--no-playlist',
    '--quiet',
    '--no-warnings',
    '--no-simulate',
    '--print', '%(uploader)s',
    '--print', '%(webpage_url)s',
    url
  ];

  execFile(ytDlpPath, args, async (error, stdout, stderr) => {
    if (error || !fs.existsSync(filePath)) {
      console.error('Помилка yt-dlp:', stderr || error);
      await ctx.telegram.editMessageText(
        ctx.chat.id,
        statusMsg.message_id,
        null,
        '❌ Не вдалося завантажити. Можливо, відео приватне або занадто велике.'
      );
      return;
    }

    try {
      const fileSizeMB = fs.statSync(filePath).size / (1024 * 1024);
      if (fileSizeMB > 50) {
        await ctx.telegram.editMessageText(
          ctx.chat.id,
          statusMsg.message_id,
          null,
          `❌ Відео занадто велике (${fileSizeMB.toFixed(1)} МБ). Ліміт Telegram — 50 МБ.`
        );
        return;
      }

      // Дістаємо автора та чисте посилання з виводу yt-dlp
      const lines = stdout.trim().split('\n').map((line) => line.trim());
      const author = lines[0] && lines[0] !== 'NA' ? lines[0] : null;
      const originalUrl = lines[1] && lines[1] !== 'NA' ? lines[1] : url;

      let caption = `🔗 <a href="${originalUrl}">Оригінал відео</a>`;
      if (author) {
        caption = `👤 <b>Автор:</b> ${escapeHtml(author)}\n` + caption;
      }

      await ctx.replyWithVideo(
        { source: filePath },
        { caption, parse_mode: 'HTML' }
      );
      await ctx.telegram.deleteMessage(ctx.chat.id, statusMsg.message_id);
    } catch (sendError) {
      console.error('Помилка відправки:', sendError);
      await ctx.reply('❌ Помилка під час відправки файлу в Telegram.');
    } finally {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200);
  res.end('Bot is running');
}).listen(PORT, () => console.log(`HTTP server on port ${PORT}`));

bot.launch();
console.log('Бот запущений!');

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
