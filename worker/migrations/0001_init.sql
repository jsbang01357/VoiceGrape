CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  -- 등급 기준. 기록을 지워도 줄지 않고, 관리자가 조정할 수 있어 records와 따로 센다.
  analysis_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

-- 토큰은 SHA-256 해시만 저장한다.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

-- 음성 자체는 저장하지 않는다. 브라우저가 계산한 지표만 받는다.
CREATE TABLE records (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  mean_pitch REAL NOT NULL,
  mean_f1 REAL NOT NULL,
  mean_f2 REAL NOT NULL,
  female_ratio REAL NOT NULL,
  male_ratio REAL NOT NULL,
  estimated_age INTEGER NOT NULL,
  mean_hnr REAL NOT NULL,
  jitter REAL NOT NULL,
  shimmer REAL NOT NULL,
  speech_rate REAL NOT NULL,
  condition_score REAL NOT NULL,
  articulation_score REAL NOT NULL,
  passage TEXT NOT NULL
);
CREATE INDEX records_user_time ON records (user_id, created_at);

CREATE TABLE favorites (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  UNIQUE (user_id, text)
);

-- 로그인 실패와 가입 시도. IP별 속도 제한에 쓴다.
CREATE TABLE attempts (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX attempts_ip_at ON attempts (ip, at);
CREATE INDEX attempts_at ON attempts (at);
