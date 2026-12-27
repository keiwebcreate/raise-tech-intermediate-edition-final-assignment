<script setup lang="ts">
import { computed } from 'vue'

import type { Post, PostDetail } from '@/features/posts/postsApi'
import { fetchPostLikes } from './likeApi'
import LikeControls from './LikeControls.vue'
import { usePostLikeStore } from './postLikeStore'

// 投稿のハートと数
const props = defineProps<{ post: Post | PostDetail }>()

const likes = usePostLikeStore()
const liked = computed(() => likes.isLiked(props.post))
const count = computed(() => likes.likeCount(props.post))
</script>

<template>
  <LikeControls
    :liked="liked"
    :count="count"
    :fetch-likers="(cursor) => fetchPostLikes(post.id, cursor)"
    @toggle="likes.toggle(post)"
  />
</template>
