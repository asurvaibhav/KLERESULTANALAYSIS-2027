import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../app.js';
import { generateUsernameBase } from '../utils/security.js';

describe('New Activation and Login Flow Integration Tests', () => {
  it('generates clean lowercase usernames without special characters', () => {
    expect(generateUsernameBase('Dr. Sunita.Kulkarni@kle.edu.in')).toBe('dr.sunita.kulkarni');
    expect(generateUsernameBase('student_123@college.ac.in')).toBe('student_123');
  });

  it('exposes activation and login endpoints', async () => {
    const res = await request(app).post('/api/v1/auth/activate/request-otp').send({
      mobile: '9876543210',
    });
    // Should return 200 OK (even if user not found for security, or success response)
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});
