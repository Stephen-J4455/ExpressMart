// Supabase reuses channels by topic. Bind once, then share the state with
// chat screens and the signed-in user's presence publisher.
const sessions = new Map();

export function shareUserPresence(client, userId, { onChange, publish = false }) {
  let session = sessions.get(userId);
  if (!session) {
    session = { members: new Set(), channel: null, joined: false };
    sessions.set(userId, session);
  }
  const member = { onChange, publish };
  session.members.add(member);

  const publishing = () => [...session.members].some((item) => item.publish);
  const track = () => {
    void session.channel.track({
      actor_id: userId,
      actor_type: "user",
      app_state: "active",
      online_at: new Date().toISOString(),
    }).catch(() => {});
  };

  function connect() {
    const channel = client.channel(`presence:user:${userId}`, {
      config: { presence: { key: String(userId) } },
    });
    session.channel = channel;
    channel.on("presence", { event: "sync" }, () => {
      if (session.channel !== channel) return;
      session.online = Object.values(channel.presenceState()).some((entries) =>
        entries.some((entry) => entry.actor_type === "user"),
      );
      for (const item of session.members) item.onChange?.(session.online);
    }).subscribe((status) => {
      if (session.channel !== channel) return;
      session.joined = status === "SUBSCRIBED";
      if (session.joined && publishing()) track();
    });
  }

  if (!session.channel && !session.closing) connect();
  else if (publish && session.joined) track();
  if (session.online !== undefined) onChange?.(session.online);

  return () => {
    if (!session.members.delete(member) || !session.channel) return;
    const channel = session.channel;
    if (session.members.size) {
      if (publish && !publishing() && session.joined) {
        void channel.untrack().catch(() => {});
      }
      return;
    }

    // A rapid reopen must wait until the old topic leaves the client's cache.
    session.closing = true;
    session.channel = null;
    session.joined = false;
    session.online = undefined;
    return client.removeChannel(channel).finally(() => {
      session.closing = false;
      if (session.members.size) connect();
      else sessions.delete(userId);
    });
  };
}
