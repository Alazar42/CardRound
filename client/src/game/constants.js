export const ROUND_LABELS = {
  attack: "Attack Round",
  defense: "Defense Round",
  trick: "Trick Round",
  boost: "Boost Round"
};

export const SEAT_POSITIONS = ["bottom", "right", "top", "left"];

export function buildSeatOrder(players, selfId) {
  if (!Array.isArray(players) || players.length === 0) {
    return [];
  }
  const ids = players.map((player) => (typeof player === "string" ? player : player.id));
  const index = ids.indexOf(selfId);
  if (index === -1) {
    return ids.slice(0, 4);
  }
  const ordered = [selfId, ...ids.slice(index + 1), ...ids.slice(0, index)];
  return ordered.slice(0, 4);
}
