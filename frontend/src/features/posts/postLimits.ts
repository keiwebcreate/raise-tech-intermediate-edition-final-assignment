// 投稿の本文の上限（文字。前後の空白と改行は数えない。post.md）
export const POST_MAX_LENGTH = 280

// 投稿の画像の上限と、受ける形式（post.md 3章。サーバーでも確かめる）
export const IMAGE_MAX_COUNT = 4
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

// 投稿の動画の上限と、受ける形式（post.md 3章。サーバーでも確かめる）
export const VIDEO_TYPE = 'video/mp4'
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024
export const VIDEO_MAX_SECONDS = 140
