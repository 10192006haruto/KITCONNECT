export async function updateInteractionResponse(
  applicationId: string,
  token: string,
  content: string,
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
