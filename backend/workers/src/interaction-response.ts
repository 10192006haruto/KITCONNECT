const interestWelcomeTitles = [
  "🎉 ようこそ！waiwaiの世界へ！！！",
  "🏕️ 新しい遊び場が解放されました！！",
  "🙌 仲間がひとり増えたぞーーー！！！",
  "🎮 パーティーへの参加が完了しました！",
  "🐣 新たなwaiwaiメンバー、爆誕！！！",
  "🚀 君の挑戦はここから始まる！",
  "👀 おっ、君も気になっちゃったか〜！",
];

export function buildInterestWelcomeMessage(): string {
  const title = interestWelcomeTitles[
    Math.floor(Math.random() * interestWelcomeTitles.length)
  ];
  return [
    `# ${title}`,
    "",
    "君も今日から、このアイデアの仲間入りだ！",
    "",
    "ちょっと話を聞くだけでも大歓迎！！！",
    "",
    "-# はぶぽむは君の参加を待っていたぞ。",
  ].join("\n");
}

export async function updateInteractionResponse(
  applicationId: string,
  token: string,
  content: string,
  threadUrl?: string,
): Promise<void> {
  const url =
    `https://discord.com/api/v10/webhooks/` +
    `${encodeURIComponent(applicationId)}/` +
    `${encodeURIComponent(token)}/messages/@original`;

  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      content,
      allowed_mentions: {
        parse: [],
      },
      ...(threadUrl && {
        components: [{
          type: 1,
          components: [{
            type: 2,
            style: 5,
            label: "さっそく混ざりに行く！！",
            emoji: { name: "🚀" },
            url: threadUrl,
          }],
        }],
      }),
    }),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(
      `Discord response update failed: HTTP ${response.status}`,
    );
  }
}
