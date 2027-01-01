import { createClient } from 'jsr:@supabase/supabase-js@2';
import type { EdgeConfig } from './env.ts';

export interface QueryError {
  message: string;
  code?: string;
}

export interface QueryResult<T> {
  data: T | null;
  error: QueryError | null;
}

export interface FilterBuilder {
  select(columns?: string): FilterBuilder;
  insert(values: Record<string, unknown> | Record<string, unknown>[]): FilterBuilder;
  update(values: Record<string, unknown>): FilterBuilder;
  delete(): FilterBuilder;
  eq(column: string, value: unknown): FilterBuilder;
  neq(column: string, value: unknown): FilterBuilder;
  in(column: string, values: unknown[]): FilterBuilder;
  is(column: string, value: null | boolean): FilterBuilder;
  not(column: string, operator: string, value: unknown): FilterBuilder;
  lt(column: string, value: unknown): FilterBuilder;
  lte(column: string, value: unknown): FilterBuilder;
  gt(column: string, value: unknown): FilterBuilder;
  gte(column: string, value: unknown): FilterBuilder;
  order(column: string, opts?: { ascending?: boolean }): FilterBuilder;
  limit(count: number): FilterBuilder;
  maybeSingle<T = Record<string, unknown>>(): Promise<QueryResult<T>>;
  single<T = Record<string, unknown>>(): Promise<QueryResult<T>>;
  then<TResult1 = QueryResult<Record<string, unknown>[]>, TResult2 = never>(
    onfulfilled?:
      | ((value: QueryResult<Record<string, unknown>[]>) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2>;
}

export interface AuthUserSummary {
  id: string;
  email?: string;
}

export interface AuthSessionBundle {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: AuthUserSummary;
}

export interface DbClientLike {
  from(table: string): FilterBuilder;
  rpc<T = unknown>(
    fn: string,
    params?: Record<string, unknown>
  ): Promise<QueryResult<T>>;
  auth: {
    getUser(jwt?: string): Promise<QueryResult<{ user: AuthUserSummary | null }>>;
    signInWithPassword(credentials: {
      email: string;
      password: string;
    }): Promise<QueryResult<{ user: AuthUserSummary | null; session: AuthSessionBundle | null }>>;
    signOut?(): Promise<{ error: QueryError | null }>;
    admin: {
      createUser(params: {
        email: string;
        password: string;
        email_confirm?: boolean;
        user_metadata?: Record<string, unknown>;
      }): Promise<QueryResult<{ user: AuthUserSummary | null }>>;
      deleteUser(userId: string): Promise<QueryResult<unknown>>;
      updateUserById(
        userId: string,
        attributes: {
          password?: string;
          ban_duration?: string;
          email_confirm?: boolean;
          user_metadata?: Record<string, unknown>;
        }
      ): Promise<QueryResult<{ user: AuthUserSummary | null }>>;
      signOut(
        jwt: string,
        scope?: 'global' | 'local' | 'others'
      ): Promise<{ error: QueryError | null }>;
    };
  };
}

export interface ClientFactory {
  admin(): DbClientLike;
  user(authorizationHeader: string): DbClientLike;
  throwaway(): DbClientLike;
}

export function createClientFactory(config: EdgeConfig): ClientFactory {
  return {
    admin(): DbClientLike {
      return createClient(config.supabaseUrl, config.secretKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      }) as unknown as DbClientLike;
    },
    user(authorizationHeader: string): DbClientLike {
      return createClient(config.supabaseUrl, config.publishableKey, {
        global: {
          headers: {
            Authorization: authorizationHeader,
          },
        },
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      }) as unknown as DbClientLike;
    },
    throwaway(): DbClientLike {
      return createClient(config.supabaseUrl, config.publishableKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      }) as unknown as DbClientLike;
    },
  };
}
