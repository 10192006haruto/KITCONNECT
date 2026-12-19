import { isDiscordId } from "./discord-authorization";

export function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value);
}

export function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const actual = Object.keys(value);

  return actual.length === keys.length &&
    keys.every(key =>
      Object.prototype.hasOwnProperty.call(value, key)
    );
}

export function isValidContent(
  value: unknown,
): value is string {
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 2000;
}

export function readNonceIdeaId(
  value: unknown,
  prefix: "a" | "i" | "o" | "v" | "p" | "n" | "u" | "g",
): string | null {
  if (
    typeof value !== "string" ||
    !value.startsWith(prefix)
  ) {
    return null;
  }

  const ideaId = value.slice(1);

  return isDiscordId(ideaId) ? ideaId : null;
}

export function isValidThreadPayload(
  payload: unknown,
): boolean {
  if (
    !isRecord(payload) ||
    !hasExactKeys(payload, ["name"])
  ) {
    return false;
  }

  const name = payload.name;

  return typeof name === "string" &&
    name.trim().length > 0 &&
    name.length <= 100;
}

export function hasNoMentions(
  value: unknown,
): boolean {
  return isRecord(value) &&
    hasExactKeys(value, ["parse"]) &&
    Array.isArray(value.parse) &&
    value.parse.length === 0;
}

export function hasSafeReplyMentions(
  value: unknown,
): boolean {
  return isRecord(value) &&
    hasExactKeys(value, ["parse", "replied_user"]) &&
    Array.isArray(value.parse) &&
    value.parse.length === 0 &&
    value.replied_user === false;
}

// Keep the approved titles in sync with GAS ideaPostDiscussion.js.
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

export function hasDiscussionMentions(
  value: unknown,
  content: string,
): boolean {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["parse", "users"]) ||
    !Array.isArray(value.parse) ||
    value.parse.length !== 1 ||
    value.parse[0] !== "everyone" ||
    !Array.isArray(value.users) ||
    value.users.length !== 1 ||
    !isDiscordId(value.users[0])
  ) {
    return false;
  }

  const userId = value.users[0];
  const hereCount = (content.match(/@here/g) ?? []).length;
  const userMentions =
    content.match(/<@!?[0-9]+>/g) ?? [];

  return !content.includes("@everyone") &&
    !/<@&[0-9]+>/.test(content) &&
    hereCount === 1 &&
    userMentions.length === 1 &&
    userMentions[0] === `<@${userId}>`;
}

export function hasValidMessageReference(
  value: unknown,
  ideaId: string,
): boolean {
  return isRecord(value) &&
    hasExactKeys(value, [
      "message_id",
      "fail_if_not_exists",
    ]) &&
    value.message_id === ideaId &&
    value.fail_if_not_exists === true;
}

// Keep these approved variants in sync with GAS ideaPostDiscussion.js.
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

interface ExpectedButton {
  label: string;
  style: number;
  customId: string;
  emoji?: string;
}

function hasExpectedButtons(
  value: unknown,
  expected: readonly ExpectedButton[],
): boolean {
  if (
    !Array.isArray(value) ||
    value.length !== 1
  ) {
    return false;
  }

  const row = value[0];

  if (
    !isRecord(row) ||
    !hasExactKeys(row, ["type", "components"]) ||
    row.type !== 1 ||
    !Array.isArray(row.components) ||
    row.components.length !== expected.length
  ) {
    return false;
  }

  return row.components.every((button, index) => {
    const spec = expected[index];

    return isRecord(button) &&
      hasExactKeys(button, [
        "type",
        "style",
        "label",
        "custom_id",
        ...(spec.emoji ? ["emoji"] : []),
      ]) &&
      button.type === 2 &&
      button.style === spec.style &&
      button.label === spec.label &&
      button.custom_id === spec.customId &&
      (!spec.emoji || (isRecord(button.emoji) &&
        hasExactKeys(button.emoji, ["name"]) &&
        button.emoji.name === spec.emoji));
  });
}

export function hasInterestButton(
  value: unknown,
  ideaId: string,
): boolean {
  return [{ label: "気になる" }, ...interestButtons].some(button =>
    hasExpectedButtons(value, [{ ...button, style: 1, customId: `interest:${ideaId}` }]),
  );
}

export function hasVenueButtons(
  value: unknown,
  ideaId: string,
  design: "legacy" | "current" = "legacy",
): boolean {
  return hasExpectedButtons(value, [
    {
      label: design === "current" ? "借りる！" : "会場を借りる",
      style: 3,
      customId: `venue_required:${ideaId}`,
    },
    {
      label: design === "current" ? "借りない！" : "会場を借りない",
      style: 2,
      customId: `venue_not_required:${ideaId}`,
    },
  ]);
}

const currentVenueContent = [
  "# 🏫 会場はどうする？",
  "",
  "企画を実現するための第一歩！",
  "",
  "今回の企画では、会場を借りる必要はある？",
  "",
  "- 🏫 会場を借りる：会場の確保・調整が必要な企画",
  "- 🌐 会場を借りない：会場の確保・調整が不要な企画",
  "",
  "ボタンを押して、次のステップに進もう！",
].join("\n");

// Keep approved project copy in sync with GAS projectPublication.js.

const projectPublicationTitles = [
  "🎉 KITHUB、新企画始動！！！",
  "🚀 ついに動き出したぞーーー！！！",
  "🎬 KITHUB、新エピソード制作決定！！！",
  "🔥 祭りの準備が始まりました。",
  "📖 KITHUBの歴史に新たな１ページ！！",
  "💥 おいおいおい、本当に始まっちゃったぞ！！",
  "🌍 世界を変えるかもしれない企画、始動！！",
  "🐣 アイデア、爆誕！！！！",
];

const projectPublicationEndings = [
  "みんなでwaiwaiしながら、企画を育てていこうぜ！！！",
  "ここまで来たら、やるしかないよなぁ！？",
  "さあ、俺たちの本気を見せてやろうぜ！！！",
  "5分でも、少人数でも、面白ければ全部OK！！！",
  "思いついた人も、集まった人も、みんな最高だ！！",
  "KITHUBの可能性は無限大だああああ！！！",
  "一人の「やりたい！」が、みんなの挑戦になりました。",
  "ここから伝説を作っていこうぜ！！！",
];

const projectPublicationThoughts = [
  "なお、BOTは開催日を楽しみに待っています。",
  "企画の成功を祈っております。全力で。",
  "ここまで来た君たち、なかなかやるじゃん。",
  "KITHUBの新しい歴史を観測中……",
  "この企画を見届けるまで、BOTは眠れません。",
];

const projectNoticeLines = [
  "# 🙌 一緒にやりたい人、大募集！！！",
  "",
  "- 参加してみたい！",
  "- 企画を手伝いたい！",
  "- これなら教えられるぞ！",
  "- もっと面白いこと思いついた！",
  "",
  "どんな関わり方でも大歓迎！！！",
  "",
  "## 🏁 開催に向けて準備しよう！",
  "",
  "- [ ] 主催者を決める",
  "- [ ] 開催日時を決める",
  "- [ ] 開催内容を決める",
  "- [ ] 仲間を集める",
  "- [ ] waiwaiする！！！",
];

const projectUpdateGuide = [
  "# 📝 企画情報を育てよう！！！",
  "",
  "話し合いで決まったことを、元の企画メッセージに反映できるぞ！",
  "",
  "## 💡 やり方",
  "",
  "発案者・役員は、下の入力例をコピーして、変更したい項目だけ残してこのスレッドに投稿してね！",
  "",
  "```text",
  "!企画更新",
  "主催者：ふら",
  "開催日時：12月22日 17:00",
  "最低開催人数：3人",
  "開催形式：対面",
  "開催内容：ラズパイ体験会",
  "会場：ACT314",
  "ステータス：参加者募集中",
  "```",
  "",
  "## 🚦 ステータスを変更しよう！",
  "",
  "- 🟡 開催準備中",
  "- 🔵 参加者募集中",
  "- 🟢 開催決定",
  "- 🟣 開催終了",
  "- 🔴 中止",
  "",
  "コマンドを送ったら、はぶぽむが企画情報を更新するよ！",
  "-# 入力しなかった項目はそのまま。反映されるまで少し待ってね。",
].join("\n");

const projectUpdateReplies = [
  "🔨 おおお！！企画が育ってきたぞ！！！\n\n企画情報を更新しました！",
  "入力内容を確認してね！ `!企画更新` に続けて項目名と値を1行ずつ書いてください。",
  "企画情報を変更できるのは発案者と役員です。",
  "企画情報を更新できませんでした。入力内容を短くして再度お試しください。",
  "この企画の公開メッセージは更新に対応していません。",
];

export function isValidProjectEditPayload(payload: unknown): boolean {
  return isRecord(payload) &&
    hasExactKeys(payload, ["content", "allowed_mentions"]) &&
    isValidContent(payload.content) &&
    projectPublicationTitles.some(title => (payload.content as string).startsWith(`# ${title}\n`)) &&
    hasNoMentions(payload.allowed_mentions);
}

const commonMessageKeys = [
  "content",
  "nonce",
  "enforce_nonce",
  "allowed_mentions",
] as const;

function hasValidForwardPayload(payload: Record<string, unknown>, ideaId: string, ideaChannelId?: string): boolean {
  if (hasExactKeys(payload, commonMessageKeys)) return true;
  const reference = payload.message_reference;
  return isDiscordId(ideaChannelId) &&
    hasExactKeys(payload, [...commonMessageKeys, "message_reference"]) &&
    isRecord(reference) &&
    hasExactKeys(reference, ["type", "message_id", "channel_id"]) &&
    reference.type === 1 && reference.message_id === ideaId && reference.channel_id === ideaChannelId;
}

export function isValidMessagePayload(
  kind: import("./discord-authorization").DiscordChannelKind,
  payload: unknown,
  channelId: string,
  ideaChannelId?: string,
): boolean {
  if (
    !isRecord(payload) ||
    !isValidContent(payload.content) ||
    payload.enforce_nonce !== true
  ) {
    return false;
  }

  const content = payload.content;

  switch (kind) {
    case "idea": {
      const ideaId = readNonceIdeaId(payload.nonce, "a");

      return ideaId !== null &&
        hasExactKeys(payload, [
          ...commonMessageKeys,
          "message_reference",
          "components",
        ]) &&
        (content === "興味がある人は、ぜひ一緒に話しましょう！" ||
          interestMessages.includes(content)) &&
        hasSafeReplyMentions(payload.allowed_mentions) &&
        hasValidMessageReference(
          payload.message_reference,
          ideaId,
        ) &&
        hasInterestButton(payload.components, ideaId);
    }

    case "discussion_thread": {
      const ideaId = readNonceIdeaId(payload.nonce, "i");

      return ideaId !== null &&
        ideaId === channelId &&
        hasExactKeys(payload, commonMessageKeys) &&
        (content.startsWith("## 議論をはじめよう\n") ||
          initialNoticeTitles.some(title => content.startsWith(`# ${title}\n`))) &&
        hasDiscussionMentions(
          payload.allowed_mentions,
          content,
        );
    }

    case "officer": {
      const ideaId = readNonceIdeaId(payload.nonce, "o");

      return ideaId !== null &&
        hasValidForwardPayload(payload, ideaId, ideaChannelId) &&
        (
          content.startsWith("## 開催準備の確認\n") ||
          content.startsWith("# 📣 KITHUB、新企画の予感！！！\n")
        ) &&
        hasNoMentions(payload.allowed_mentions);
    }

    case "officer_thread": {
      const ideaId = readNonceIdeaId(payload.nonce, "v");

      return ideaId !== null &&
        hasExactKeys(payload, [
          ...commonMessageKeys,
          "components",
        ]) &&
        hasNoMentions(payload.allowed_mentions) &&
        (
          (
            content === "会場を借りる必要がありますか？" &&
            hasVenueButtons(payload.components, ideaId, "legacy")
          ) ||
          (
            content === currentVenueContent &&
            hasVenueButtons(payload.components, ideaId, "current")
          )
        );
    }

    case "project": {
      const ideaId = readNonceIdeaId(payload.nonce, "p");

      return ideaId !== null &&
        hasValidForwardPayload(payload, ideaId, ideaChannelId) &&
        (content.startsWith("## 企画下書き\n") ||
          projectPublicationTitles.some(title => content.startsWith(`# ${title}\n`))) &&
        hasNoMentions(payload.allowed_mentions);
    }

    case "project_thread": {
      const commandId = readNonceIdeaId(payload.nonce, "u");
      if (commandId) {
        return hasExactKeys(payload, [...commonMessageKeys, "message_reference"]) &&
          projectUpdateReplies.includes(content) &&
          hasSafeReplyMentions(payload.allowed_mentions) &&
          hasValidMessageReference(payload.message_reference, commandId);
      }
      if (readNonceIdeaId(payload.nonce, "g") === channelId) {
        return hasExactKeys(payload, commonMessageKeys) &&
          content === projectUpdateGuide && hasNoMentions(payload.allowed_mentions);
      }
      const threadId = readNonceIdeaId(payload.nonce, "n");
      return threadId === channelId &&
        hasExactKeys(payload, commonMessageKeys) &&
        hasNoMentions(payload.allowed_mentions) &&
        projectPublicationEndings.some(ending =>
          projectPublicationThoughts.some(thought =>
            content === [...projectNoticeLines, "", ending, "", `-# ${thought}`].join("\n"),
          ),
        );
    }

    default:
      return false;
  }
}
