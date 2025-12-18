import {
    WebSocketGateway,
    WebSocketServer,
    OnGatewayConnection,
    OnGatewayDisconnect,
} from '@nestjs/websockets';
import { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { Redis } from 'ioredis';

@WebSocketGateway({
    cors: {
        origin: '*',
    },
})
export class MigrationGateway
    implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
    @WebSocketServer()
    server: Server;

    private clientSockets: Map<string, Socket> = new Map();
    private redis: Redis;
    private redisSubscriber: Redis;

    onModuleInit() {
        this.redis = new Redis({
            host: process.env.REDIS_HOST || 'redis',
            port: parseInt(process.env.REDIS_PORT || '6379'),
        });

        this.redisSubscriber = new Redis({
            host: process.env.REDIS_HOST || 'redis',
            port: parseInt(process.env.REDIS_PORT || '6379'),
        });

        // Subscribe to migration events
        this.redisSubscriber.subscribe('migration:progress', 'migration:complete', 'migration:error');

        this.redisSubscriber.on('message', (channel, message) => {
            try {
                if (!this.server) {
                    console.warn('WebSocket server not initialized yet, skipping message');
                    return;
                }

                const data = JSON.parse(message);

                switch (channel) {
                    case 'migration:progress':
                        this.server.emit('migration:progress', data);
                        break;
                    case 'migration:complete':
                        this.server.emit('migration:complete', data);
                        break;
                    case 'migration:error':
                        this.server.emit('migration:error', data);
                        break;
                }
            } catch (error) {
                console.error(`Error processing Redis message from ${channel}:`, error);
            }
        });
    }

    async onModuleDestroy() {
        await this.redisSubscriber.unsubscribe();
        await this.redisSubscriber.quit();
        await this.redis.quit();
    }

    handleConnection(client: Socket) {
        console.log(`Client connected: ${client.id}`);
        this.clientSockets.set(client.id, client);
    }

    handleDisconnect(client: Socket) {
        console.log(`Client disconnected: ${client.id}`);
        this.clientSockets.delete(client.id);
    }
}
