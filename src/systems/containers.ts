/** Strictly typed per-chest resource storage & transfer helpers. */

export const CONTAINER_RESOURCES = ['wood', 'stone', 'food', 'fangs', 'silk', 'embers'] as const;
export type ContainerResourceKey = (typeof CONTAINER_RESOURCES)[number];

export type ResourceBag = Record<ContainerResourceKey, number>;
export type ContainerMap = Record<string, ResourceBag>;

export const MAX_CONTAINER_STACK = 9999;

export function emptyResourceBag(): ResourceBag {
  return { wood: 0, stone: 0, food: 0, fangs: 0, silk: 0, embers: 0 };
}

export function chestKeyFor(gx: number, gz: number, layer = 0): string {
  return `${Math.round(gx)},${Math.round(gz)},${Math.max(0, Math.min(2, Math.round(layer)))}`;
}

export function normalizeContainers(raw: unknown): ContainerMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: ContainerMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^-?\d+,-?\d+,\d+$/.test(key) || !val || typeof val !== 'object') continue;
    const bag = emptyResourceBag();
    const rec = val as Record<string, unknown>;
    let hasAny = false;
    for (const rk of CONTAINER_RESOURCES) {
      const n = Math.max(0, Math.min(MAX_CONTAINER_STACK, Math.floor(Number(rec[rk]) || 0)));
      bag[rk] = n;
      if (n > 0) hasAny = true;
    }
    if (hasAny) out[key] = bag;
  }
  return out;
}

export function getOrCreateContainer(map: ContainerMap, key: string): ResourceBag {
  if (!map[key]) map[key] = emptyResourceBag();
  return map[key];
}

export interface TransferResult {
  moved: number;
  playerValue: number;
  chestValue: number;
}

/**
 * Transfers up to `amount` units between player inventory and a chest safely.
 * Never produces negative counts or exceeds MAX_CONTAINER_STACK.
 */
export function transferResource(
  playerBag: Partial<Record<ContainerResourceKey, number>>,
  chestBag: ResourceBag,
  resource: ContainerResourceKey,
  direction: 'toChest' | 'toPlayer',
  amount: number,
): TransferResult {
  const req = Math.max(0, Math.floor(Number(amount) || 0));
  const pCur = Math.max(0, Math.floor(Number(playerBag[resource]) || 0));
  const cCur = Math.max(0, Math.floor(Number(chestBag[resource]) || 0));
  if (req === 0) return { moved: 0, playerValue: pCur, chestValue: cCur };

  if (direction === 'toChest') {
    const moved = Math.min(req, pCur, MAX_CONTAINER_STACK - cCur);
    playerBag[resource] = pCur - moved;
    chestBag[resource] = cCur + moved;
    return { moved, playerValue: pCur - moved, chestValue: cCur + moved };
  }
  const moved = Math.min(req, cCur, MAX_CONTAINER_STACK - pCur);
  chestBag[resource] = cCur - moved;
  playerBag[resource] = pCur + moved;
  return { moved, playerValue: pCur + moved, chestValue: cCur - moved };
}

export function totalContainerItems(bag: ResourceBag | undefined): number {
  if (!bag) return 0;
  let sum = 0;
  for (const rk of CONTAINER_RESOURCES) sum += Math.max(0, bag[rk] || 0);
  return sum;
}
