using UnityEngine;

namespace Wildbound3D
{
    /// <summary>
    /// AI for the Chapter 6 Alpha Forest Boar boss.
    /// Chases the player when in aggro range and performs melee tusk charges.
    /// </summary>
    public class AlphaBoarBoss : MonoBehaviour
    {
        public Transform targetPlayer;
        public float maxHp = 280f;
        public float currentHp = 280f;
        public float aggroRange = 18f;
        public float attackRange = 2.4f;
        public float moveSpeed = 5.2f;
        public float attackDamage = 14f;
        public float attackCooldown = 1.4f;

        private float _cooldown;

        private void Update()
        {
            if (targetPlayer == null || currentHp <= 0f) return;
            _cooldown = Mathf.Max(0f, _cooldown - Time.deltaTime);

            Vector3 diff = targetPlayer.position - transform.position;
            diff.y = 0f;
            float dist = diff.magnitude;

            if (dist < aggroRange && dist > attackRange)
            {
                Vector3 dir = diff.normalized;
                transform.position += dir * moveSpeed * Time.deltaTime;
                transform.rotation = Quaternion.Slerp(transform.rotation, Quaternion.LookRotation(dir), Time.deltaTime * 8f);
            }
            else if (dist <= attackRange && _cooldown <= 0f)
            {
                _cooldown = attackCooldown;
                WildboundGameManager.Instance.hp = Mathf.Max(0f, WildboundGameManager.Instance.hp - attackDamage);
            }
        }

        public void TakeDamage(float dmg)
        {
            currentHp = Mathf.Max(0f, currentHp - dmg);
            if (currentHp <= 0f)
            {
                WildboundGameManager.Instance.GainExp(120);
                gameObject.SetActive(false);
            }
        }
    }
}
