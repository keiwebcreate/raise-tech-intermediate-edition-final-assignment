import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { useLeaveGuard } from '../useLeaveGuard'

describe('変えたまま離れるときの確認', () => {
  enableAutoUnmount(afterEach)

  async function open(needsConfirm: () => boolean, options?: { onUpdate: boolean }) {
    let guard!: ReturnType<typeof useLeaveGuard>
    const Editing = defineComponent(() => {
      guard = options ? useLeaveGuard(needsConfirm, options) : useLeaveGuard(needsConfirm)
      return () => h('p', '編集中')
    })
    const Other = { render: () => h('p', 'ほか') }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/edit', component: Editing },
        { path: '/a', component: Other },
        { path: '/b', component: Other },
      ],
    })
    await router.push('/edit')
    mount(
      defineComponent(() => () => h(RouterView)),
      { global: { plugins: [router] } },
    )
    await flushPromises()
    const path = () => router.currentRoute.value.path
    return { router, guard, path }
  }

  // 移ろうとする（答えを待つ間は終わらないので、待たずに返す）
  async function go(router: Awaited<ReturnType<typeof open>>['router'], to: string) {
    const done = router.push(to)
    await flushPromises()
    return { done }
  }

  it('聞く必要がなければ、そのまま移る', async () => {
    const { router, guard, path } = await open(() => false)

    await go(router, '/a')

    expect(guard.confirming.value).toBe(false)
    expect(path()).toBe('/a')
  })

  it('onUpdate があれば同じ画面の group の変更も確認し、キャンセルと破棄が効く', async () => {
    const { router, guard } = await open(() => true, { onUpdate: true })
    const first = await go(router, '/edit?group=5')
    expect(guard.confirming.value).toBe(true)
    expect(router.currentRoute.value.fullPath).toBe('/edit')
    guard.confirming.value = false
    await first.done
    expect(router.currentRoute.value.fullPath).toBe('/edit')
    const second = await go(router, '/edit?group=5')
    guard.discard()
    await second.done
    expect(router.currentRoute.value.fullPath).toBe('/edit?group=5')
  })

  it('onUpdate を付けなければ同じ画面の group の変更では聞かない', async () => {
    const { router, guard } = await open(() => true)
    await router.push('/edit?group=5')
    expect(guard.confirming.value).toBe(false)
    expect(router.currentRoute.value.fullPath).toBe('/edit?group=5')
  })

  it('聞く必要があれば、答えが出るまで移らない。「破棄する」で移る', async () => {
    const { router, guard, path } = await open(() => true)

    const { done } = await go(router, '/a')
    expect(guard.confirming.value).toBe(true)
    expect(path()).toBe('/edit')

    guard.discard()
    await done

    expect(guard.confirming.value).toBe(false)
    expect(path()).toBe('/a')
  })

  // 「キャンセル」・Esc・外側を押したときは、ダイアログが閉じる
  it('ダイアログが閉じたら残る。次に移ろうとしたら、また聞く', async () => {
    const { router, guard, path } = await open(() => true)

    const { done } = await go(router, '/a')
    guard.confirming.value = false
    await done

    expect(path()).toBe('/edit')
    await go(router, '/a')
    expect(guard.confirming.value).toBe(true)
  })

  it('待っている間に次の移動が来たら、前の分は残るにして、次の行き先を聞き直す', async () => {
    const { router, guard, path } = await open(() => true)

    const first = await go(router, '/a')
    const second = await go(router, '/b')
    await first.done

    expect(guard.confirming.value).toBe(true)
    guard.discard()
    await second.done
    expect(path()).toBe('/b')
  })

  it('聞いている間に必要がなくなったら（ログアウトなど）、次の移動はそのまま移る', async () => {
    let dirty = true
    const { router, guard, path } = await open(() => dirty)
    await go(router, '/a')

    dirty = false
    await go(router, '/b')

    expect(guard.confirming.value).toBe(false)
    expect(path()).toBe('/b')
  })
})
