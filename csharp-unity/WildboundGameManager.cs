using UnityEngine;

namespace Wildbound3D
{
    public enum HeroClass { Ranger, Scout }

    /// <summary>
    /// Manages the 6-chapter WILDBOUND survival progression:
    /// Sharp Stone -> Real Knife -> Fish -> Iron Axe & Wood -> 3-Stage Cabin -> Alpha Boar.
    /// </summary>
    public class WildboundGameManager : MonoBehaviour
    {
        public static WildboundGameManager Instance { get; private set; }

        [Header("Hero")]
        public HeroClass selectedHero = HeroClass.Ranger;
        public string heroName = "Ranger";
        public int level = 1;
        public float exp = 0f, nextExp = 40f;
        public float hp = 100f, maxHp = 100f;
        public float hunger = 100f, maxHunger = 100f;

        [Header("Inventory & Progression")]
        public int wood = 0;
        public int stone = 0;
        public int food = 1;
        public int knifeTier = 0; // 0=Hands, 1=Sharp Stone, 2=Real Knife, 3=Hunter's Blade
        public bool hasAxe = false;
        public int cabinStage = 0; // 0..3
        public int chapter = 1;
        public int fishCaught = 0;
        public int woodChopped = 0;

        [Header("World References")]
        public Transform cabinSite;
        public GameObject[] cabinStageObjects; // Length 3: Foundation, Walls, Roof
        public AlphaBoarBoss boarBoss;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        private void Update()
        {
            hunger = Mathf.Max(0f, hunger - Time.deltaTime * 0.42f);
            if (hunger <= 0f) hp = Mathf.Max(0f, hp - Time.deltaTime * 2.2f);

            if (cabinStage >= 3 && cabinSite != null && Vector3.Distance(transform.position, cabinSite.position) < 7.5f)
            {
                hp = Mathf.Min(maxHp, hp + Time.deltaTime * 2.5f);
            }
        }

        public void PerformInteract(Vector3 origin, float radius)
        {
            Collider[] hits = Physics.OverlapSphere(origin, radius);
            foreach (var h in hits)
            {
                if (h.CompareTag("AlphaBoar") && boarBoss != null)
                {
                    int dmg = knifeTier >= 3 ? 42 : knifeTier == 2 ? 22 : hasAxe ? 18 : 12;
                    boarBoss.TakeDamage(dmg);
                    return;
                }
                if (h.CompareTag("SharpStone"))
                {
                    knifeTier = 1; stone += 2;
                    Destroy(h.gameObject);
                    GainExp(22);
                    return;
                }
                if (h.CompareTag("Tree"))
                {
                    int gain = hasAxe ? 4 : 2;
                    wood += gain; woodChopped += gain;
                    GainExp(22);
                    return;
                }
                if (h.CompareTag("Rock"))
                {
                    stone += 2;
                    GainExp(18);
                    return;
                }
                if (h.CompareTag("Fish"))
                {
                    food++; fishCaught++;
                    GainExp(18);
                    return;
                }
            }
        }

        public void EatFood()
        {
            if (food <= 0) return;
            food--;
            hunger = Mathf.Min(maxHunger, hunger + 34f);
            hp = Mathf.Min(maxHp, hp + 20f);
        }

        public void GainExp(float amount)
        {
            bool cabinBuff = cabinStage >= 3 && cabinSite != null;
            exp += cabinBuff ? amount * 2f : amount;
            while (exp >= nextExp)
            {
                exp -= nextExp;
                level++;
                nextExp *= 1.45f;
                maxHp += 20f;
                hp = maxHp;
            }
            CheckChapterProgress();
        }

        public bool TryBuildCabinNextStage()
        {
            if (cabinStage == 0 && wood >= 4) { wood -= 4; cabinStage = 1; }
            else if (cabinStage == 1 && wood >= 4 && stone >= 2) { wood -= 4; stone -= 2; cabinStage = 2; }
            else if (cabinStage == 2 && wood >= 4 && stone >= 2) { wood -= 4; stone -= 2; cabinStage = 3; }
            else return false;

            for (int i = 0; i < cabinStageObjects.Length; i++)
                cabinStageObjects[i].SetActive(i < cabinStage);

            GainExp(35);
            return true;
        }

        private void CheckChapterProgress()
        {
            if (chapter == 1 && knifeTier >= 1) chapter = 2;
            else if (chapter == 2 && knifeTier >= 2) chapter = 3;
            else if (chapter == 3 && fishCaught >= 2) chapter = 4;
            else if (chapter == 4 && hasAxe && woodChopped >= 12) chapter = 5;
            else if (chapter == 5 && cabinStage >= 3)
            {
                chapter = 6;
                if (boarBoss != null) boarBoss.gameObject.SetActive(true);
            }
        }
    }
}
