import {Injectable, NotFoundException} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {MIGRATION_JOB, MIGRATION_QUEUE} from "../../constants/queue.constants";

@Injectable()
export class MigrationService {
    constructor(
        @InjectQueue(MIGRATION_QUEUE)
        private readonly queue: Queue,
    ) {}

    // async getStatus(jobId: string) {
    //     const job = await this.queue.getJob(jobId);
    //
    //     if (!job) {
    //         throw new NotFoundException('Job not found');
    //     }
    //
    //     return {
    //         id: job.id,
    //         state: await job.getState(),
    //         progress: job.progress,
    //         failedReason: job.failedReason,
    //         returnvalue: job.returnvalue,
    //     };
    // }

    async enqueueMigration(filePath: string) {
        const job = await this.queue.add(
            MIGRATION_JOB,
            { filePath },
            {
                attempts: 3,
                backoff: {
                    type: 'exponential',
                    delay: 30_000,
                },
                removeOnComplete: true,
                removeOnFail: false,
            },
        );

        return {
            jobId: job.id,
            status: 'queued',
        };
    }
}
