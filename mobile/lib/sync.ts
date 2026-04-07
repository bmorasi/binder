import { BinderApi, BinderCard } from '@/lib/api';
import { getConflictPolicy } from '@/lib/conflicts';
import { PendingAction, getPendingActions, replacePendingActions } from '@/lib/offline';

export function cardsMatch(a: BinderCard, b: BinderCard) {
  if (a.apiId && b.apiId) return a.apiId === b.apiId;
  return a.name === b.name && a.game === b.game && a.set === b.set;
}

export async function replayPendingActions(): Promise<{ processed: number; failed: number }> {
  const queue = await getPendingActions();
  if (!queue.length) return { processed: 0, failed: 0 };

  const remaining: PendingAction[] = [];
  let processed = 0;
  const policy = await getConflictPolicy();
  const userCardsCache = new Map<string, BinderCard[]>();

  async function getUserCards(userId: string) {
    if (!userCardsCache.has(userId)) {
      const cards = await BinderApi.getCards(userId);
      userCardsCache.set(userId, Array.isArray(cards) ? cards : []);
    }
    return userCardsCache.get(userId) || [];
  }

  for (const action of queue) {
    try {
      if (action.type === 'add-card') {
        const userCards = await getUserCards(action.payload.userId);
        const existing = userCards.find((item) => item.listId === action.payload.card.listId && cardsMatch(item, action.payload.card));

        if (existing && policy === 'skip') {
          processed += 1;
          continue;
        }

        if (existing && policy === 'merge' && existing._id) {
          const nextQuantity = Number(existing.quantity || 1) + Number(action.payload.card.quantity || 1);
          const updated = await BinderApi.updateCard(existing._id, {
            ...existing,
            ...action.payload.card,
            userId: action.payload.userId,
            quantity: nextQuantity,
            listId: action.payload.card.listId,
            list: action.payload.card.list,
          });
          userCardsCache.set(action.payload.userId, userCards.map((item) => item._id === existing._id ? updated : item));
        } else {
          const created = await BinderApi.addCard({
            ...action.payload.card,
            userId: action.payload.userId,
          });
          userCardsCache.set(action.payload.userId, [created, ...userCards]);
        }
      } else if (action.type === 'delete-card') {
        await BinderApi.deleteCard(action.payload.cardId, action.payload.userId);
        const userCards = await getUserCards(action.payload.userId);
        userCardsCache.set(action.payload.userId, userCards.filter((item) => item._id !== action.payload.cardId));
      }
      processed += 1;
    } catch {
      remaining.push(action);
    }
  }

  await replacePendingActions(remaining);
  return { processed, failed: remaining.length };
}
