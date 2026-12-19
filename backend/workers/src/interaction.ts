export type IdeaAction =
  | "interest"
  | "venue_required"
  | "venue_not_required";

export interface IdeaInteraction {
  action: IdeaAction;
  idea_id: string;
  user_id: string;
  guild_id: string;
  interaction_id: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  ) {
    return value as Record<string, unknown>;
  }

  return {};
}

function isDiscordId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{17,20}$/.test(value)
  );
}

export function parseIdeaInteraction(
  input: unknown,
): IdeaInteraction | null {
  const interaction = asRecord(input);

  if (interaction.type !== 3) {
    return null;
  }

  const data = asRecord(interaction.data);
  const member = asRecord(interaction.member);
  const user = asRecord(member.user);

  if (
    data.component_type !== 2 ||
    typeof data.custom_id !== "string"
  ) {
    return null;
  }

  const match = data.custom_id.match(
    /^(interest|venue_required|venue_not_required):(\d{17,20})$/,
  );

  if (!match) {
    return null;
  }

  if (
    !isDiscordId(user.id) ||
    !isDiscordId(interaction.guild_id) ||
    !isDiscordId(interaction.id)
  ) {
    return null;
  }

  return {
    action: match[1] as IdeaAction,
    idea_id: match[2],
    user_id: user.id,
    guild_id: interaction.guild_id,
    interaction_id: interaction.id,
  };
}
