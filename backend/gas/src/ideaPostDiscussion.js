function prepareIdeaCheckDiscussions(ideas, candidates, settings) {
  if (candidates.length === 0) {
    return;
  }

  const records = getIdeaCheckRecords(ideas);
  const discord = {
    ...settings,
    botId: fetchIdeaCheckBotId(settings.worker),
    messageHistory: new Map(),
  };

  for (const idea of candidates) {
    const record = records.get(idea.id);
    if (!record) {
      throw new Error(`Ideas に元投稿 ${idea.id} の行がありません。`);
    }

    const title = buildIdeaCheckTitle(idea);
    let threadId;
    if (record.threadId) {
      threadId = readIdeaCheckId(record.threadId, "Ideas の thread_id");
    } else {
      const thread = createIdeaCheckThread(idea.id, title, discord);
      threadId = saveIdeaCheckArtifact(
        ideas,
        idea.id,
        record,
        "thread_id",
        thread.id,
      );
    }

    if (!record.initialNoticeId) {
      const notice = postIdeaCheckInitialNotice(idea, threadId, discord);
      saveIdeaCheckArtifact(
        ideas,
        idea.id,
        record,
        "initial_notice_id",
        notice.id,
      );
    }

    if (!record.announcementMessageId) {
      const announcement = postIdeaCheckInterestButton(idea, discord);

      saveIdeaCheckArtifact(
        ideas,
        idea.id,
        record,
        "announcement_message_id",
        announcement.id,
      );
    }

    prepareOfficerDiscussion(ideas, idea, record, discord);
  }
}

const initialNoticeTitles = [
  "🫶 なんかwaiwaiしそうだぞーーー！！！",
  "✊ おいおいおい！！！なんかいい案でてんじゃん！！！",
  "📡 面白そうな電波を受信しました！！！",
  "🎬 KITHUB、新エピソード開始！！！",
  "🗒️ ここから始まる、KITHUBとしての１ページ",
  "🌍 世界を変えるかもしれないアイデアを持ってきた！！！",
  "⚡️ 退屈している暇はないぞ！！！",
  "🚀 なんか始まりそうだぞーーー！！！",
];

const initialNoticeSubtitles = [
  "🔥 とりあえずwaiwaiしようぜ！！！",
  "🧠 みんなの頭脳を分けてくれ〜〜〜！！！！",
  "💭 みんなの妄想を聞かせてくれ！！！",
  "🚀 さあ、どこまで話を広げようか！！！",
  "🎨 みんなで好き勝手にアイデアを描こう！",
  "💡 天才のひらめき、お待ちしております。",
  "🐣 小さな思いつき、大歓迎！！！",
  "🛠️ これ、俺らなら何ができるんだ？？？",
  "👀 で、何しちゃう？？？",
  "🌱 このアイデア、どこまで育つんだろう？",
  "🪄 みんなで面白いことにしてやろうぜ！",
  "🧩 誰かの思いつきと誰かの得意を合体させよう！",
  "🌋 アイデアを噴火させろーーーー！！！",
  "🎉 おもろそうなことは、みんなでやるに限る！！",
];

const initialNoticeThoughts = [
  "この企画の運命は君たちに託された！！！！",
  "なお、BOTは企画には参加できません。",
  "BOTは皆さんのwaiwaiを観測しています。",
  "とりあえず喋ればなんとかなる説。",
  "ここから伝説が始まるかもしれない。",
  "おもろいことしたもん勝ち。",
];

function postIdeaCheckInitialNotice(idea, threadId, discord) {
  const title = initialNoticeTitles[Math.floor(Math.random() * initialNoticeTitles.length)];
  const subtitle = initialNoticeSubtitles[Math.floor(Math.random() * initialNoticeSubtitles.length)];
  const thought = initialNoticeThoughts[Math.floor(Math.random() * initialNoticeThoughts.length)];
  const sourceUrl = `https://discord.com/channels/${discord.guildId}/${discord.channelId}/${idea.id}`;
  const sourceLine = `🔗 [元のアイデアを見る](${sourceUrl})`;
  const legacySourceLine = `[🔗 元のアイデアを見る](${sourceUrl})`;
  const summary = ((idea.content || "").trim() || "詳しくは元の投稿をご覧ください。")
    .replace(/@/g, "@\u200B")
    .split(/\r\n|\r|\n/)
    .map(line => `> ${line}`)
    .join("\n");
  const before = [
    `# ${title}`,
    "",
    `@here <@${idea.author.id}>`,
    "",
    "## 💡 今回の「やりたい！」",
    "",
  ].join("\n");
  const after = [
    "",
    `## ${subtitle}`,
    "",
    "まだ何も決まってなくても大丈夫！",
    "ここからみんなで面白くしていこう！！！",
    "",
    "### 💭 何する？",
    "",
    "- こんなことやってみたい！",
    "- それなら俺もできるぞ！",
    "- こうしたらもっとおもろそう！",
    "",
    "### 🙌 いつやる？何人でやる？",
    "",
    "- 5分でもいいじゃん！",
    "- 少人数でもいいじゃん！！",
    "- 集まったらやっちゃおうぜ！！！",
    "",
    "## 🐣 ここから企画が育っていきます。",
    "",
    `-# ${thought}`,
    "",
    `## ${sourceLine}`,
  ].join("\n");
  return postIdeaCheckMessage(
    threadId,
    idea.id,
    discord,
    {
      nonce: `i${idea.id}`,
      content: buildIdeaCheckMessageContent(before, summary, after),
      allowed_mentions: { parse: ["everyone"], users: [idea.author.id] },
    },
    (message) =>
      typeof message.content === "string" &&
      ((message.content.startsWith("## 議論をはじめよう\n") &&
        message.content.endsWith(`元の投稿 <${sourceUrl}>`)) ||
        (initialNoticeTitles.some(title => message.content.startsWith(`# ${title}\n`)) &&
          (message.content.endsWith(sourceLine) || message.content.endsWith(legacySourceLine)))),
  );
}

function buildIdeaCheckMessageContent(before, summary, after) {
  const available = 2000 - before.length - after.length - 2;
  const excerpt =
    summary.length > available
      ? `${summary.slice(0, available - 1).replace(/[\uD800-\uDBFF]$/, "")}…`
      : summary;
  return [before, excerpt, after].join("\n");
}

function buildIdeaCheckTitle(idea) {
  const firstLine = (idea.content || "").trim().split(/\r?\n/, 1)[0].trim();
  const title = firstLine
    .slice(0, 100)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim();
  return title || `アイデア ${idea.id}`;
}

const interestMessages = [
  "👀 おっ、なんか面白そうなアイデアが来たぞ！！ちょっとでも気になったら、一緒に話してみよ〜！",
  "🌱 新しいアイデア爆誕！！面白そうじゃない？みんなで育てていこうぜ〜！",
  "おっ、これ楽しそう！ちょっと話を聞いてみたい人も大歓迎だよ〜！",
  "新しい挑戦の予感.........？",
  "新しい一歩の予感.........？",
  "これはwaiwaiの予感.........？",
  "うおおおおおおおおお！！！新しいアイデアだああああああ！！！！！！！！！",
  "【速報】KITHUBまた何か始める模様........？？？？",
  "これは、もうやるしかないのでは？？？",
];

const interestButtons = [
  { label: "のぞいてみる！", emoji: "👀" },
  { label: "ちょっと気になる！", emoji: "👀" },
  { label: "混ざりたい！", emoji: "🙌" },
  { label: "現場を見に行く", emoji: "👀" },
  { label: "現場に急行する", emoji: "🧯" },
  { label: "この波に乗る", emoji: "🏄" },
  { label: "凸る！！！", emoji: "🏃" },
];

function postIdeaCheckInterestButton(idea, discord) {
  const content =
    interestMessages[Math.floor(Math.random() * interestMessages.length)];
  const button =
    interestButtons[Math.floor(Math.random() * interestButtons.length)];
  const customId = `interest:${idea.id}`;

  return postIdeaCheckMessage(
    discord.channelId,
    idea.id,
    discord,
    {
      nonce: `a${idea.id}`,
      content,
      message_reference: {
        message_id: idea.id,
        fail_if_not_exists: true,
      },
      allowed_mentions: {
        parse: [],
        replied_user: false,
      },
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 1,
              label: button.label,
              emoji: { name: button.emoji },
              custom_id: customId,
            },
          ],
        },
      ],
    },
    (message) =>
      message.message_reference?.message_id === idea.id &&
      (message.components || []).some((row) =>
        (row.components || []).some(
          (component) => component.custom_id === customId,
        ),
      ),
  );
}
