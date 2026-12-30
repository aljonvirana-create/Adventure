using UnityEngine;

namespace Wildbound3D
{
    /// <summary>
    /// Third-person moving 3D human controller for WILDBOUND (Ranger / Scout).
    /// Supports WASD relative to camera, Shift sprint, smooth rotation,
    /// Q/R or right-click camera orbit, scroll zoom, and F/Left-Click tool swing.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class PlayerController3D : MonoBehaviour
    {
        [Header("Movement")]
        public float walkSpeed = 6.0f;
        public float sprintSpeed = 9.2f;
        public float rotationLerp = 14.0f;
        public float gravity = -19.6f;

        [Header("Camera Orbit")]
        public Transform cameraTransform;
        public float camDistance = 11.5f;
        public float camHeight = 5.5f;
        public float orbitSpeed = 110f;
        private float _camYaw;

        [Header("Articulated Rig Joints (Optional Procedural Animation)")]
        public Transform hips;
        public Transform torso;
        public Transform leftArm, rightArm;
        public Transform leftLeg, rightLeg;

        [Header("Interaction")]
        public float interactRadius = 3.2f;
        public float swingCooldown = 0.34f;
        private float _swingTimer;
        private float _cooldownTimer;
        private float _walkCycle;

        private CharacterController _cc;
        private Vector3 _velocity;

        private void Awake()
        {
            _cc = GetComponent<CharacterController>();
            if (cameraTransform == null && Camera.main != null)
                cameraTransform = Camera.main.transform;
        }

        private void Update()
        {
            HandleCameraInput();
            HandleMovement();
            HandleAction();
            UpdateProceduralAnimation();
            UpdateCameraFollow();
        }

        private void HandleCameraInput()
        {
            if (Input.GetKey(KeyCode.Q)) _camYaw += orbitSpeed * Time.deltaTime;
            if (Input.GetKey(KeyCode.R)) _camYaw -= orbitSpeed * Time.deltaTime;
            if (Input.GetMouseButton(1))
                _camYaw += Input.GetAxis("Mouse X") * 3.5f;

            float scroll = Input.GetAxis("Mouse ScrollWheel");
            if (Mathf.Abs(scroll) > 0.001f)
                camDistance = Mathf.Clamp(camDistance - scroll * 6f, 6f, 20f);
        }

        private void HandleMovement()
        {
            float ix = Input.GetAxisRaw("Horizontal");
            float iz = Input.GetAxisRaw("Vertical");
            Vector3 input = new Vector3(ix, 0f, iz).normalized;

            bool isSprinting = Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift);
            float speed = isSprinting ? sprintSpeed : walkSpeed;

            if (input.sqrMagnitude > 0.01f)
            {
                Vector3 moveDir = Quaternion.Euler(0f, _camYaw, 0f) * input;
                _cc.Move(moveDir * speed * Time.deltaTime);

                Quaternion targetRot = Quaternion.LookRotation(moveDir, Vector3.up);
                transform.rotation = Quaternion.Slerp(transform.rotation, targetRot, Time.deltaTime * rotationLerp);
                _walkCycle += Time.deltaTime * (isSprinting ? 13.5f : 8.5f);
            }
            else
            {
                _walkCycle += Time.deltaTime * 1.9f;
            }

            if (_cc.isGrounded && _velocity.y < 0f) _velocity.y = -2f;
            _velocity.y += gravity * Time.deltaTime;
            _cc.Move(_velocity * Time.deltaTime);
        }

        private void HandleAction()
        {
            if (_cooldownTimer > 0f) _cooldownTimer -= Time.deltaTime;
            if (_swingTimer > 0f) _swingTimer -= Time.deltaTime;

            if ((Input.GetKeyDown(KeyCode.F) || Input.GetKeyDown(KeyCode.Space) || Input.GetMouseButtonDown(0))
                && _cooldownTimer <= 0f)
            {
                _swingTimer = 0.28f;
                _cooldownTimer = swingCooldown;
                WildboundGameManager.Instance?.PerformInteract(transform.position, interactRadius);
            }

            if (Input.GetKeyDown(KeyCode.E))
                WildboundGameManager.Instance?.EatFood();
        }

        private void UpdateProceduralAnimation()
        {
            if (hips == null || leftLeg == null || rightLeg == null) return;

            bool moving = new Vector2(Input.GetAxisRaw("Horizontal"), Input.GetAxisRaw("Vertical")).sqrMagnitude > 0.01f;
            float stride = Mathf.Sin(_walkCycle);

            if (moving)
            {
                leftLeg.localRotation = Quaternion.Euler(stride * 36f, 0f, 0f);
                rightLeg.localRotation = Quaternion.Euler(-stride * 36f, 0f, 0f);
                if (leftArm != null) leftArm.localRotation = Quaternion.Euler(-stride * 30f, 0f, 0f);
                if (rightArm != null && _swingTimer <= 0f)
                    rightArm.localRotation = Quaternion.Euler(stride * 26f, 0f, 0f);
            }
            else
            {
                leftLeg.localRotation = Quaternion.Lerp(leftLeg.localRotation, Quaternion.identity, Time.deltaTime * 10f);
                rightLeg.localRotation = Quaternion.Lerp(rightLeg.localRotation, Quaternion.identity, Time.deltaTime * 10f);
                if (leftArm != null) leftArm.localRotation = Quaternion.identity;
            }

            if (rightArm != null && _swingTimer > 0f)
            {
                float t = 1f - (_swingTimer / 0.28f);
                float angle = t < 0.35f ? -110f * (t / 0.35f) : -110f + 165f * ((t - 0.35f) / 0.65f);
                rightArm.localRotation = Quaternion.Euler(angle, 0f, 0f);
            }
        }

        private void UpdateCameraFollow()
        {
            if (cameraTransform == null) return;
            Vector3 offset = Quaternion.Euler(0f, _camYaw, 0f) * new Vector3(0f, camHeight, -camDistance);
            cameraTransform.position = Vector3.Lerp(cameraTransform.position, transform.position + offset, Time.deltaTime * 8f);
            cameraTransform.LookAt(transform.position + Vector3.up * 1.4f);
        }
    }
}
