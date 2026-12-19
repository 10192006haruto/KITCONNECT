import { describe, expect, it } from "vitest";
import { parseIdeaInteraction } from "../src/interaction";

const ideaId = "1234567890123456789";
const userId = "2234567890123456789";
const guildId = "3234567890123456789";
const interactionId = "4234567890123456789";

function createInteraction(customId: string) {
  return {
    type: 3,
    id: interactionId,
    guild_id: guildId,
    member: {
      user: {
        id: userId,
      },
    },
    data: {
      component_type: 2,
      custom_id: customId,
    },
  };
}

describe("Idea Interaction", () => {
  it.each([
    "interest",
    "venue_required",
    "venue_not_required",
  ])("%s ボタンを解析する", (action) => {
    const result = parseIdeaInteraction(
      createInteraction(`${action}:${ideaId}`),
    );

    expect(result).toEqual({
      action,
      idea_id: ideaId,
      user_id: userId,
      guild_id: guildId,
      interaction_id: interactionId,
    });
  });

  it("未対応の操作を拒否する", () => {
    expect(parseIdeaInteraction(
      createInteraction(`unknown:${ideaId}`),
    )).toBeNull();
  });

  it("不正なアイデアIDを拒否する", () => {
    expect(parseIdeaInteraction(
      createInteraction("interest:invalid"),
    )).toBeNull();
  });

  it("ユーザー情報のない操作を拒否する", () => {
    expect(parseIdeaInteraction({
      ...createInteraction(`interest:${ideaId}`),
      member: {},
    })).toBeNull();
  });

  it("サーバーIDのない操作を拒否する", () => {
    expect(parseIdeaInteraction({
      ...createInteraction(`interest:${ideaId}`),
      guild_id: undefined,
    })).toBeNull();
  });

  it("ボタン以外のInteractionを拒否する", () => {
    expect(parseIdeaInteraction({
      ...createInteraction(`interest:${ideaId}`),
      type: 1,
    })).toBeNull();
  });
});
