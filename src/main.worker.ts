import {NestFactory} from "@nestjs/core";
import {MigrationModule} from "./migration/migration.module";

async function bootstrap() {
    await NestFactory.createApplicationContext(
        MigrationModule,
    );
    console.log('Worker starts')

}
bootstrap();
