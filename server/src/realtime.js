// Socket.IO trip rooms. Clients connect with their JWT, then `join` a trip; membership is
// checked server-side. All state changes go through REST; sockets only broadcast them.
import { Server } from 'socket.io';
import { verifyToken, getRole } from './middleware/auth.js';

let io = null;

export function attachRealtime(httpServer, corsOrigin) {
  io = new Server(httpServer, { cors: { origin: corsOrigin } });

  io.use((socket, next) => {
    try {
      const payload = verifyToken(socket.handshake.auth?.token ?? '');
      socket.data.user = { id: payload.sub, name: payload.name };
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('join', async (tripId, ack) => {
      const role = await getRole(tripId, socket.data.user.id).catch(() => null);
      if (!role) return ack?.({ ok: false });
      socket.join(`trip:${tripId}`);
      socket.to(`trip:${tripId}`).emit('presence', { user: socket.data.user, joined: true });
      ack?.({ ok: true, role });
    });
    socket.on('leave', (tripId) => socket.leave(`trip:${tripId}`));
  });
  return io;
}

export function emitTrip(tripId, event, payload) {
  io?.to(`trip:${tripId}`).emit(event, payload);
}
