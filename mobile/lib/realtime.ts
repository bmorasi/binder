import { io } from 'socket.io-client';

import { API_BASE_URL, BinderCard } from '@/lib/api';

const REALTIME_BASE_URL = (globalThis as any)?.process?.env?.EXPO_PUBLIC_REALTIME_BASE_URL || API_BASE_URL;

type RealtimeHandlers = {
  onConnectedChange?: (connected: boolean) => void;
  onCardCreated?: (card: BinderCard) => void;
  onCardUpdated?: (card: BinderCard) => void;
  onCardDeleted?: (payload: { _id: string }) => void;
};

export function subscribeToBinderRealtime(userId: string, handlers: RealtimeHandlers) {
  const socket = io(REALTIME_BASE_URL, {
    transports: ['websocket'],
    autoConnect: true,
  });

  socket.on('connect', () => {
    handlers.onConnectedChange?.(true);
  });

  socket.on('disconnect', () => {
    handlers.onConnectedChange?.(false);
  });

  socket.on('card:created', (card: BinderCard & { userId?: string }) => {
    if (!userId || !card?.userId || card.userId === userId) {
      handlers.onCardCreated?.(card);
    }
  });

  socket.on('card:updated', (card: BinderCard & { userId?: string }) => {
    if (!userId || !card?.userId || card.userId === userId) {
      handlers.onCardUpdated?.(card);
    }
  });

  socket.on('card:deleted', (payload: { _id: string }) => {
    handlers.onCardDeleted?.(payload);
  });

  return () => {
    socket.disconnect();
  };
}
