export type Env = { DB: D1Database };

export type User = {
  id: number;
  name: string;
  is_admin: number;
  analysis_count: number;
  created_at: number;
  last_login_at: number | null;
};

export type AppContext = { Bindings: Env; Variables: { user: User } };
