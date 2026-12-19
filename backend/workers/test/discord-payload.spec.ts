import { describe, expect, it } from "vitest";

import {
  isValidContent,
  isValidThreadPayload,
  isValidMessagePayload,
  readNonceIdeaId,
} from "../src/discord-payload";

import type {
  DiscordChannelKind,
} from "../src/discord-authorization";

const ideaId = "1582692748551651351";
const userId = "1582692748551651352";
const otherId = "1582692748551651353";

const common = {
  enforce_nonce: true,
  allowed_mentions: { parse: [] },
};

const announcement = {
  ...common,
  content: "興味がある人は、ぜひ一緒に話しましょう！",
  nonce: `a${ideaId}`,
  allowed_mentions: {
    parse: [],
    replied_user: false,
  },
  message_reference: {
    message_id: ideaId,
    fail_if_not_exists: true,
  },
  components: [{
    type: 1,
    components: [{
      type: 2,
      style: 1,
      label: "気になる",
      custom_id: `interest:${ideaId}`,
    }],
  }],
};

const discussion = {
  ...common,
  content: `## 議論をはじめよう\n@here <@${userId}>`,
  nonce: `i${ideaId}`,
  allowed_mentions: {
    parse: ["everyone"],
    users: [userId],
  },
};

const officer = {
  ...common,
  content: "## 開催準備の確認\nテスト",
  nonce: `o${ideaId}`,
};

const venue = {
  ...common,
  content: "会場を借りる必要がありますか？",
  nonce: `v${ideaId}`,
  components: [{
    type: 1,
    components: [
      {
        type: 2,
        style: 3,
        label: "会場を借りる",
        custom_id: `venue_required:${ideaId}`,
      },
      {
        type: 2,
        style: 2,
        label: "会場を借りない",
        custom_id: `venue_not_required:${ideaId}`,
      },
    ],
  }],
};

const project = {
  ...common,
  content: "## 企画下書き\nテスト",
  nonce: `p${ideaId}`,
};

describe("Message content validation", () => {
  it.each(["a", "a".repeat(1999), "a".repeat(2000)])(
    "accepts valid content",
    (content) => {
      expect(isValidContent(content)).toBe(true);
    },
  );

  it.each([
    "",
    "   ",
    "\n",
    "a".repeat(2001),
    null,
    undefined,
    123,
  ])("rejects invalid content", (content) => {
    expect(isValidContent(content)).toBe(false);
  });
});

describe("Thread payload validation", () => {
  it.each(["a", "a".repeat(99), "a".repeat(100)])(
    "accepts valid thread name",
    (name) => {
      expect(isValidThreadPayload({ name })).toBe(true);
    },
  );

  it.each([
    null,
    undefined,
    {},
    { name: "" },
    { name: "   " },
    { name: "a".repeat(101) },
    { name: 123 },
    { name: "test", type: 12 },
    { name: "test", auto_archive_duration: 60 },
  ])("rejects invalid thread payload: %j", (payload) => {
    expect(isValidThreadPayload(payload)).toBe(false);
  });
});

describe("Nonce validation", () => {
  const prefixes = ["a", "i", "o", "v", "p"] as const;

  it.each(prefixes)("accepts prefix %s", (prefix) => {
    expect(readNonceIdeaId(
      `${prefix}${ideaId}`, prefix,
    )).toBe(ideaId);
  });

  it.each([
    null,
    undefined,
    123,
    "",
    ideaId,
    `x${ideaId}`,
    "a123",
    `a${ideaId}extra`,
  ])("rejects invalid nonce: %j", (nonce) => {
    expect(readNonceIdeaId(nonce, "a")).toBeNull();
  });
});

describe("Allowed message payloads", () => {
  const cases: {
    kind: DiscordChannelKind;
    payload: unknown;
  }[] = [
    { kind: "idea", payload: announcement },
    { kind: "discussion_thread", payload: discussion },
    { kind: "officer", payload: officer },
    { kind: "officer_thread", payload: venue },
    { kind: "project", payload: project },
  ];

  it.each(cases)("accepts $kind", ({ kind, payload }) => {
    expect(isValidMessagePayload(
      kind, payload, ideaId,
    )).toBe(true);
  });

  it.each(cases)(
    "rejects extra fields for $kind",
    ({ kind, payload }) => {
      expect(isValidMessagePayload(kind, {
        ...(payload as object),
        embeds: [],
      }, ideaId)).toBe(false);
    },
  );

  it.each(cases)(
    "requires enforce_nonce for $kind",
    ({ kind, payload }) => {
      expect(isValidMessagePayload(kind, {
        ...(payload as object),
        enforce_nonce: false,
      }, ideaId)).toBe(false);
    },
  );

  it("rejects posting to project threads", () => {
    expect(isValidMessagePayload(
      "project_thread", project, ideaId,
    )).toBe(false);
  });
});

describe("Announcement payload restrictions", () => {
  const messages = [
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
  const buttons = [
    { label: "のぞいてみる！", emoji: "👀" },
    { label: "ちょっと気になる！", emoji: "👀" },
    { label: "混ざりたい！", emoji: "🙌" },
    { label: "現場を見に行く", emoji: "👀" },
    { label: "現場に急行する", emoji: "🧯" },
    { label: "この波に乗る", emoji: "🏄" },
    { label: "凸る！！！", emoji: "🏃" },
  ];

  it.each(messages.flatMap(content => buttons.map(button => ({ content, button }))))(
    "accepts approved announcement and button: $button.label",
    ({ content, button }) => {
      const component = { ...announcement.components[0].components[0], label: button.label, emoji: { name: button.emoji } };
      expect(isValidMessagePayload("idea", { ...announcement, content, components: [{ type: 1, components: [component] }] }, ideaId)).toBe(true);
      expect(isValidMessagePayload("idea", { ...announcement, content, components: [{ type: 1, components: [{ ...component, emoji: { name: "🚫" } }] }] }, ideaId)).toBe(false);
    },
  );

  it.each([
    { content: "unexpected message" },
    { nonce: `p${ideaId}` },
    { allowed_mentions: { parse: ["everyone"] } },
    {
      allowed_mentions: {
        parse: [],
        replied_user: true,
      },
    },
    {
      message_reference: {
        message_id: otherId,
        fail_if_not_exists: true,
      },
    },
    {
      message_reference: {
        message_id: ideaId,
        fail_if_not_exists: false,
      },
    },
    { components: [] },
    {
      components: [{
        type: 1,
        components: [{
          ...announcement.components[0].components[0],
          custom_id: `interest:${otherId}`,
        }],
      }],
    },
    {
      components: [{
        type: 1,
        components: [{
          ...announcement.components[0].components[0],
          label: "unexpected",
        }],
      }],
    },
  ])("rejects modified announcement: %j", (override) => {
    expect(isValidMessagePayload("idea", {
      ...announcement,
      ...override,
    }, ideaId)).toBe(false);
  });
});

describe("Discussion mention restrictions", () => {
  const titles = [
    "🫶 なんかwaiwaiしそうだぞーーー！！！",
    "✊ おいおいおい！！！なんかいい案でてんじゃん！！！",
    "📡 面白そうな電波を受信しました！！！",
    "🎬 KITHUB、新エピソード開始！！！",
    "🗒️ ここから始まる、KITHUBとしての１ページ",
    "🌍 世界を変えるかもしれないアイデアを持ってきた！！！",
    "⚡️ 退屈している暇はないぞ！！！",
    "🚀 なんか始まりそうだぞーーー！！！",
  ];

  it.each(titles)("accepts new discussion title: %s", title => {
    const content = `# ${title}\n\n@here <@${userId}>\n\n> アイデア本文`;
    expect(isValidMessagePayload("discussion_thread", { ...discussion, content }, ideaId)).toBe(true);
    expect(isValidMessagePayload("discussion_thread", { ...discussion, content: content + " @everyone" }, ideaId)).toBe(false);
  });

  it.each([
    `${discussion.content} @everyone`,
    `${discussion.content} @here`,
    `${discussion.content} <@${otherId}>`,
    `${discussion.content} <@&${otherId}>`,
    `## 議論をはじめよう\n<@${userId}>`,
    `## 議論をはじめよう\n@here <@${otherId}>`,
    `## 議論をはじめよう\n@here`,
    `unexpected\n@here <@${userId}>`,
  ])("rejects invalid discussion content: %j", (content) => {
    expect(isValidMessagePayload("discussion_thread", {
      ...discussion,
      content,
    }, ideaId)).toBe(false);
  });

  it.each([
    { parse: ["everyone", "roles"], users: [userId] },
    { parse: ["everyone"], users: [userId, otherId] },
    { parse: ["everyone"], users: [otherId] },
    { parse: ["everyone"], users: [] },
    { parse: ["users"], users: [userId] },
    { parse: ["everyone"], users: ["invalid"] },
    { parse: ["everyone"], users: [userId], roles: [] },
  ])("rejects invalid allowed_mentions: %j", (mentions) => {
    expect(isValidMessagePayload("discussion_thread", {
      ...discussion,
      allowed_mentions: mentions,
    }, ideaId)).toBe(false);
  });

  it("rejects nonce and thread ID mismatch", () => {
    expect(isValidMessagePayload(
      "discussion_thread", discussion, otherId,
    )).toBe(false);
  });
});

describe("Officer and project payload restrictions", () => {
  it.each([
    { kind: "officer" as const, payload: officer },
    { kind: "project" as const, payload: project },
    { kind: "officer_thread" as const, payload: venue },
  ])("rejects mentions for $kind", ({ kind, payload }) => {
    expect(isValidMessagePayload(kind, {
      ...payload,
      allowed_mentions: { parse: ["everyone"] },
    }, ideaId)).toBe(false);
  });

  it.each([
    { kind: "officer" as const, payload: officer },
    { kind: "project" as const, payload: project },
    { kind: "officer_thread" as const, payload: venue },
  ])("rejects invalid content for $kind", ({ kind, payload }) => {
    expect(isValidMessagePayload(kind, {
      ...payload,
      content: "unexpected",
    }, ideaId)).toBe(false);
  });

  it("rejects missing venue buttons", () => {
    expect(isValidMessagePayload("officer_thread", {
      ...venue,
      components: [],
    }, ideaId)).toBe(false);
  });

  it("rejects reversed venue buttons", () => {
    expect(isValidMessagePayload("officer_thread", {
      ...venue,
      components: [{
        type: 1,
        components: [
          ...venue.components[0].components,
        ].reverse(),
      }],
    }, ideaId)).toBe(false);
  });

  it("rejects mismatched venue button ID", () => {
    expect(isValidMessagePayload("officer_thread", {
      ...venue,
      components: [{
        type: 1,
        components: [
          {
            ...venue.components[0].components[0],
            custom_id: `venue_required:${otherId}`,
          },
          venue.components[0].components[1],
        ],
      }],
    }, ideaId)).toBe(false);
  });
});

describe("Officer UI migration payload restrictions", () => {
  const currentOfficer = {
    ...officer,
    content: "# 📣 KITHUB、新企画の予感！！！\nテスト",
  };

  const currentVenue = {
    ...venue,
    content: [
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
    ].join("\n"),
    components: [{
      type: 1,
      components: [
        {
          ...venue.components[0].components[0],
          label: "借りる！",
        },
        {
          ...venue.components[0].components[1],
          label: "借りない！",
        },
      ],
    }],
  };

  it.each([officer, currentOfficer])(
    "accepts legacy and current officer messages",
    (payload) => {
      expect(isValidMessagePayload(
        "officer", payload, ideaId,
      )).toBe(true);
    },
  );

  it.each([venue, currentVenue])(
    "accepts matching venue designs",
    (payload) => {
      expect(isValidMessagePayload(
        "officer_thread", payload, ideaId,
      )).toBe(true);
    },
  );

  it.each([
    { ...venue, components: currentVenue.components },
    { ...currentVenue, components: venue.components },
  ])("rejects mixed venue designs", (payload) => {
    expect(isValidMessagePayload(
      "officer_thread", payload, ideaId,
    )).toBe(false);
  });

  it.each([
    { ...currentOfficer, content: "unexpected" },
    {
      ...currentOfficer,
      content: currentOfficer.content + "a".repeat(2000),
    },
    { ...currentOfficer, nonce: `v${ideaId}` },
    { ...currentOfficer, enforce_nonce: false },
    {
      ...currentOfficer,
      allowed_mentions: { parse: ["users"] },
    },
    {
      ...currentOfficer,
      allowed_mentions: { parse: [], users: [userId] },
    },
    { ...currentOfficer, embeds: [] },
  ])("rejects invalid current officer payloads", (payload) => {
    expect(isValidMessagePayload(
      "officer", payload, ideaId,
    )).toBe(false);
  });

  it.each([
    { ...currentVenue, content: currentVenue.content + "!" },
    { ...currentVenue, nonce: `o${ideaId}` },
    { ...currentVenue, enforce_nonce: false },
    {
      ...currentVenue,
      allowed_mentions: { parse: ["everyone"] },
    },
    {
      ...currentVenue,
      allowed_mentions: { parse: [], roles: [otherId] },
    },
    { ...currentVenue, embeds: [] },
    { ...currentVenue, components: [] },
  ])("rejects invalid current venue payloads", (payload) => {
    expect(isValidMessagePayload(
      "officer_thread", payload, ideaId,
    )).toBe(false);
  });

  it.each([
    { label: "会場を借りる" },
    { style: 4 },
    { custom_id: `venue_required:${otherId}` },
    { type: 3 },
    { disabled: true },
  ])("rejects modified current venue buttons", (change) => {
    expect(isValidMessagePayload("officer_thread", {
      ...currentVenue,
      components: [{
        type: 1,
        components: [
          {
            ...currentVenue.components[0].components[0],
            ...change,
          },
          currentVenue.components[0].components[1],
        ],
      }],
    }, ideaId)).toBe(false);
  });

  it("rejects reversed current venue buttons", () => {
    expect(isValidMessagePayload("officer_thread", {
      ...currentVenue,
      components: [{
        type: 1,
        components: [
          ...currentVenue.components[0].components,
        ].reverse(),
      }],
    }, ideaId)).toBe(false);
  });

  it("rejects additional current venue buttons", () => {
    expect(isValidMessagePayload("officer_thread", {
      ...currentVenue,
      components: [{
        type: 1,
        components: [
          ...currentVenue.components[0].components,
          currentVenue.components[0].components[0],
        ],
      }],
    }, ideaId)).toBe(false);
  });
});

for (const [kind, payload] of [["officer", officer], ["project", project]] as const) {
  it(`allows ${kind} forwards only from the configured idea channel`, () => {
    const reference = { type: 1, message_id: ideaId, channel_id: otherId };
    expect(isValidMessagePayload(kind, { ...payload, message_reference: reference }, userId, otherId)).toBe(true);
    for (const invalid of [{ ...reference, channel_id: userId }, { ...reference, message_id: userId }, { ...reference, type: 0 }, { ...reference, guild_id: userId }]) {
      expect(isValidMessagePayload(kind, { ...payload, message_reference: invalid }, userId, otherId)).toBe(false);
    }
  });
}

describe("Current officer forwarding restrictions", () => {
  const reference = {
    type: 1,
    message_id: ideaId,
    channel_id: otherId,
  };

  const forwarded = {
    ...officer,
    content: "# 📣 KITHUB、新企画の予感！！！\nテスト",
    message_reference: reference,
  };

  it("accepts a current officer message with a valid forward", () => {
    expect(isValidMessagePayload(
      "officer", forwarded, userId, otherId,
    )).toBe(true);
  });

  it.each([
    ["wrong message", { ...reference, message_id: userId }],
    ["wrong channel", { ...reference, channel_id: userId }],
    ["wrong type", { ...reference, type: 0 }],
    ["extra reference field", { ...reference, guild_id: userId }],
  ] as const)("rejects a current officer forward with %s", (_, invalid) => {
    expect(isValidMessagePayload(
      "officer",
      { ...forwarded, message_reference: invalid },
      userId,
      otherId,
    )).toBe(false);
  });

  it("rejects a forward without a configured idea channel", () => {
    expect(isValidMessagePayload(
      "officer", forwarded, userId,
    )).toBe(false);
  });

  it("rejects a forwarded message with unsafe mentions", () => {
    expect(isValidMessagePayload(
      "officer",
      {
        ...forwarded,
        allowed_mentions: { parse: ["everyone"] },
      },
      userId,
      otherId,
    )).toBe(false);
  });

  it("rejects a forwarded message with extra payload fields", () => {
    expect(isValidMessagePayload(
      "officer",
      { ...forwarded, embeds: [] },
      userId,
      otherId,
    )).toBe(false);
  });

  it("rejects an oversized forwarded message", () => {
    expect(isValidMessagePayload(
      "officer",
      {
        ...forwarded,
        content: forwarded.content + "a".repeat(2000),
      },
      userId,
      otherId,
    )).toBe(false);
  });
});

it("accepts only approved project thread notices bound to the destination thread", () => {
  const content = [
    "# 🙌 一緒にやりたい人、大募集！！！", "",
    "- 参加してみたい！", "- 企画を手伝いたい！", "- これなら教えられるぞ！", "- もっと面白いこと思いついた！", "",
    "どんな関わり方でも大歓迎！！！", "", "## 🏁 開催に向けて準備しよう！", "",
    "- [ ] 主催者を決める", "- [ ] 開催日時を決める", "- [ ] 開催内容を決める", "- [ ] 仲間を集める", "- [ ] waiwaiする！！！", "",
    "みんなでwaiwaiしながら、企画を育てていこうぜ！！！", "", "-# なお、BOTは開催日を楽しみに待っています。",
  ].join("\n");
  const payload = { ...common, content, nonce: `n${ideaId}` };
  expect(isValidMessagePayload("project_thread", payload, ideaId)).toBe(true);
  expect(isValidMessagePayload("project_thread", payload, otherId)).toBe(false);
  expect(isValidMessagePayload("project_thread", { ...payload, content: content + "@everyone" }, ideaId)).toBe(false);
  expect(isValidMessagePayload("project_thread", { ...payload, allowed_mentions: { parse: ["everyone"] } }, ideaId)).toBe(false);
});
