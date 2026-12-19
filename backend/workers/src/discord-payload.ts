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
  prefix: "a" | "i" | "o" | "v" | "p",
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

interface ExpectedButton {
  label: string;
  style: number;
  customId: string;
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
      ]) &&
      button.type === 2 &&
      button.style === spec.style &&
      button.label === spec.label &&
      button.custom_id === spec.customId;
  });
}

export function hasInterestButton(
  value: unknown,
  ideaId: string,
): boolean {
  return hasExpectedButtons(value, [
    {
      label: "気になる",
      style: 1,
      customId: `interest:${ideaId}`,
    },
  ]);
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

const commonMessageKeys = [
  "content",
  "nonce",
  "enforce_nonce",
  "allowed_mentions",
] as const;

export function isValidMessagePayload(
  kind: import("./discord-authorization").DiscordChannelKind,
  payload: unknown,
  channelId: string,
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
        content === "興味がある人は、ぜひ一緒に話しましょう！" &&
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
        content.startsWith("## 議論をはじめよう\n") &&
        hasDiscussionMentions(
          payload.allowed_mentions,
          content,
        );
    }

    case "officer": {
      const ideaId = readNonceIdeaId(payload.nonce, "o");

      return ideaId !== null &&
        hasExactKeys(payload, commonMessageKeys) &&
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
        hasExactKeys(payload, commonMessageKeys) &&
        content.startsWith("## 企画下書き\n") &&
        hasNoMentions(payload.allowed_mentions);
    }

    default:
      return false;
  }
}
