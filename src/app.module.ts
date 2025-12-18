import { Module } from '@nestjs/common';
import {MigrationModule} from "./migration/migration.module";
import {BullModule} from "@nestjs/bullmq";
import {MigrationGateway} from "./migration/gateways/migration.gateway";

@Module({
  imports: [
      BullModule.forRoot({
          connection: {
              host: process.env.REDIS_HOST || 'redis',
              port: parseInt(process.env.REDIS_PORT || '6379'),
          },
      }),
      MigrationModule
  ],
  providers: [MigrationGateway],
})
export class AppModule {}
