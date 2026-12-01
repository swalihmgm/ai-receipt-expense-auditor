from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

User = get_user_model()


class AuthTests(APITestCase):
    def test_register_and_jwt_flow(self):
        register_url = reverse('auth-register')
        response = self.client.post(
            register_url,
            {
                'username': 'alice',
                'email': 'alice@example.com',
                'password': 'strong-password-123',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['username'], 'alice')
        self.assertEqual(response.data['email'], 'alice@example.com')
        self.assertNotIn('password', response.data)

        user = User.objects.get(username='alice')
        self.assertTrue(user.check_password('strong-password-123'))
        self.assertNotEqual(user.password, 'strong-password-123')

        token_url = reverse('token-obtain-pair')
        token_resp = self.client.post(
            token_url,
            {'username': 'alice', 'password': 'strong-password-123'},
            format='json',
        )
        self.assertEqual(token_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', token_resp.data)
        self.assertIn('refresh', token_resp.data)

        refresh_url = reverse('token-refresh')
        refresh_resp = self.client.post(
            refresh_url,
            {'refresh': token_resp.data['refresh']},
            format='json',
        )
        self.assertEqual(refresh_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', refresh_resp.data)
