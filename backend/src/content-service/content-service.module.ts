import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CONTENT_SCHEMA } from '../contracts/content.contracts.js';
import { initContentDataSource } from './database/content-data-source.js';
import { CatalogController } from './catalog/catalog.controller.js';
import { CatalogService } from './catalog/catalog.service.js';
import { ImportService } from './catalog/import.service.js';
import { RoadmapService } from './catalog/roadmap.service.js';
import { CONTENT_ENTITIES } from './entities.js';
import { HealthController } from './health.controller.js';
import { ProcessingController } from './processing/processing.controller.js';
import { ProcessingService } from './processing/processing.service.js';
import { AttachmentService } from './studio/attachment.service.js';
import { ChapterService } from './studio/chapter.service.js';
import { ReadingService } from './studio/reading.service.js';
import { TextService } from './studio/text.service.js';
import { ProgressService } from './progress/progress.service.js';
import { BookController } from './book/book.controller.js';
import { BookService } from './book/book.service.js';
import { NoteService } from './studio/note.service.js';
import { NotebookService } from './studio/notebook.service.js';
import { OutlineService } from './studio/outline.service.js';
import { QueueService } from './studio/queue.service.js';
import { ReviewService } from './studio/review.service.js';
import { TemplateService } from './studio/template.service.js';
import { StudioController } from './studio/studio.controller.js';
import { InitContent1796852160295 } from './migrations/1796852160295-init-content.js';
import { CreateContentTables1796857631667 } from './migrations/1796857631667-create-content-tables.js';
import { CreateProcessingJobs1796864975073 } from './migrations/1796864975073-create-processing-jobs.js';
import { NotebooksMaterialsTemplates1796880000000 } from './migrations/1796880000000-notebooks-materials-templates.js';
import { ChapterNotes1797100000000 } from './migrations/1797100000000-chapter-notes.js';
import { FilesAndAttachments1797200000000 } from './migrations/1797200000000-files-and-attachments.js';
import { ReadingProgress1797300000000 } from './migrations/1797300000000-reading-progress.js';
import { BookPdf1797400000000 } from './migrations/1797400000000-book-pdf.js';
import { TranslateBookChapter1797500000000 } from './migrations/1797500000000-translate-book-chapter.js';
import { BookImages1797600000000 } from './migrations/1797600000000-book-images.js';
import { BookStudy1797700000000 } from './migrations/1797700000000-book-study.js';
import { QuestionBank1797800000000 } from './migrations/1797800000000-question-bank.js';
import { QuizSessions1797900000000 } from './migrations/1797900000000-quiz-sessions.js';
import { GuidingQuestionsKeepSource1798000000000 } from './migrations/1798000000000-guiding-questions-keep-source.js';
import { RelinkBookImages1798100000000 } from './migrations/1798100000000-relink-book-images.js';
import { Labs1798200000000 } from './migrations/1798200000000-labs.js';
import { ChapterTexts1798300000000 } from './migrations/1798300000000-chapter-texts.js';
import { Todos1798400000000 } from './migrations/1798400000000-todos.js';
import { FormattedText1798500000000 } from './migrations/1798500000000-formatted-text.js';
import { TodoController } from './todo/todo.controller.js';
import { TodoService } from './todo/todo.service.js';
import { QuestionBankService, QuestionEditService } from './study/question-bank.service.js';
import { QuizService } from './study/quiz.service.js';
import { StudyController } from './study/study.controller.js';

@Module({
  imports: [
    // En local se lee ../.env; en Docker las variables llegan desde docker-compose.
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('POSTGRES_HOST', 'localhost'),
        port: Number(config.get('POSTGRES_PORT', 5432)),
        username: config.getOrThrow<string>('POSTGRES_USER'),
        password: config.getOrThrow<string>('POSTGRES_PASSWORD'),
        database: config.getOrThrow<string>('POSTGRES_DB'),
        // Dueño del esquema `content`: sus tablas y su propia tabla de migraciones
        // (content.migrations) no chocan con las de auth-service.
        schema: CONTENT_SCHEMA,
        entities: CONTENT_ENTITIES,
        synchronize: false,
        // Las migraciones se importan como clases y se registran a mano aquí.
        migrations: [
          InitContent1796852160295,
          CreateContentTables1796857631667,
          CreateProcessingJobs1796864975073,
          NotebooksMaterialsTemplates1796880000000,
          ChapterNotes1797100000000,
          FilesAndAttachments1797200000000,
          ReadingProgress1797300000000,
          BookPdf1797400000000,
          TranslateBookChapter1797500000000,
          BookImages1797600000000,
          BookStudy1797700000000,
          QuestionBank1797800000000,
          QuizSessions1797900000000,
          GuidingQuestionsKeepSource1798000000000,
          RelinkBookImages1798100000000,
          Labs1798200000000,
          ChapterTexts1798300000000,
          Todos1798400000000,
          FormattedText1798500000000,
        ],
        // Las corre initContentDataSource, después de crear el esquema.
        migrationsRun: false,
      }),
      dataSourceFactory: async (options) => {
        if (!options) throw new Error('Faltan las opciones de TypeORM de content-service');
        return initContentDataSource(options);
      },
    }),
  ],
  controllers: [HealthController, CatalogController, StudioController, ProcessingController, BookController, StudyController, TodoController],
  providers: [
    CatalogService,
    ImportService,
    RoadmapService,
    NotebookService,
    TemplateService,
    OutlineService,
    QueueService,
    ReviewService,
    NoteService,
    ChapterService,
    AttachmentService,
    ReadingService,
    TextService,
    ProgressService,
    BookService,
    ProcessingService,
    QuestionBankService,
    QuestionEditService,
    QuizService,
    TodoService,
  ],
})
export class ContentServiceModule {}
