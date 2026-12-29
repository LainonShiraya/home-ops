import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('keeps only the health route public', async () => {
    await request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok', service: 'home-ops-api' });
    await request(app.getHttpServer()).get('/').expect(401);
  });

  it('rejects task operations when no trusted authenticated actor is present', () => {
    return request(app.getHttpServer()).post('/tasks').expect(401);
  });

  it('rejects reward operations when no trusted authenticated actor is present', async () => {
    await request(app.getHttpServer()).post('/rewards').send({}).expect(401);
    await request(app.getHttpServer()).get('/households/household-1/rewards').expect(401);
  });

  afterEach(async () => {
    await app.close();
  });
});
