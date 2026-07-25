export interface LobbyPickIndexInput {
  lobbyPicks: { playerId: string; playerName: string; numbers: number[] }[];
}

export interface LobbyPickIndexOutput {
  numberOwners: [number, string][];
  takenNumbers: number[];
}

self.onmessage = (event: MessageEvent<LobbyPickIndexInput>) => {
  const owners = new Map<number, string>();
  const taken = new Set<number>();
  for (const pick of event.data.lobbyPicks) {
    for (const n of pick.numbers) {
      owners.set(n, pick.playerName);
      taken.add(n);
    }
  }
  const output: LobbyPickIndexOutput = {
    numberOwners: [...owners.entries()],
    takenNumbers: [...taken],
  };
  self.postMessage(output);
};
