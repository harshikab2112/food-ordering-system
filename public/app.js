var app = angular.module("freshHubApp", []);

app.controller("FoodController", function ($scope, $http, $timeout) {
  $scope.page = document.body.getAttribute("data-page") || "home";
  $scope.menu = [];
  $scope.categories = ["All"];
  $scope.activeCategory = "All";
  $scope.searchText = "";
  $scope.cart = loadCart();
  $scope.loadingMenu = $scope.page === "home";
  $scope.apiMode = "loading";
  $scope.feedback = "";
  $scope.userFeedback = "";
  $scope.orderLookup = "";
  $scope.lookupResult = null;
  $scope.lookupError = "";
  $scope.orderSubmitting = false;
  $scope.adminOrders = [];
  $scope.adminMenu = [];
  $scope.adminSummary = {
    menuItems: 0,
    orders: 0,
    activeOrders: 0,
    revenue: 0
  };
  $scope.adminLoading = $scope.page === "admin";
  $scope.adminToken = localStorage.getItem("freshHubAdminToken") || "";
  $scope.adminLoginError = "";
  $scope.adminCredentials = {
    username: "",
    password: ""
  };
  $scope.userToken = localStorage.getItem("freshHubUserToken") || "";
  $scope.currentUser = loadUser();
  $scope.userLoginError = "";
  $scope.userSignupError = "";
  $scope.userLoginForm = {
    email: "",
    password: ""
  };
  $scope.userSignupForm = {
    name: "",
    email: "",
    phone: "",
    address: "",
    password: ""
  };
  $scope.statusOptions = ["Kitchen received", "Preparing", "Out for delivery", "Delivered"];
  $scope.spicyLevels = ["None", "Mild", "Medium", "Hot"];
  $scope.menuSaving = false;
  $scope.newMenuItem = getEmptyMenuItem();
  $scope.editingMenuSlug = "";
  $scope.checkout = {
    customer: {
      name: "",
      email: "",
      phone: "",
      address: "",
      notes: ""
    },
    paymentMethod: "Cash on Delivery"
  };

  $scope.statusSteps = ["Kitchen received", "Preparing", "Out for delivery", "Delivered"];

  if ($scope.page === "home") {
    loadMenu();
  }

  if ($scope.page === "admin") {
    if (!$scope.adminToken) {
      window.location.href = "/admin-login";
    } else {
      loadAdminData();
    }
  }

  if ($scope.page === "admin-login" && $scope.adminToken) {
    window.location.href = "/admin";
  }

  if ($scope.page === "checkout" && $scope.currentUser) {
    prefillCheckoutFromUser();
  }

  if (($scope.page === "login" || $scope.page === "signup") && $scope.currentUser) {
    window.location.href = "/";
  }

  $scope.setCategory = function (category) {
    $scope.activeCategory = category;
    $scope.feedback = "";
    loadMenu();
  };

  $scope.searchMenu = function () {
    loadMenu();
  };

  $scope.addToCart = function (item) {
    var current = $scope.cart.find(function (cartItem) {
      return cartItem.slug === item.slug;
    });

    if (current) {
      current.quantity += 1;
    } else {
      $scope.cart.push({
        slug: item.slug,
        name: item.name,
        price: item.price,
        image: item.image,
        quantity: 1
      });
    }

    saveCart();
    showFeedback(item.name + " added to cart.");
  };

  $scope.increaseQuantity = function (item) {
    item.quantity += 1;
    saveCart();
  };

  $scope.decreaseQuantity = function (item) {
    item.quantity -= 1;

    if (item.quantity <= 0) {
      $scope.removeFromCart(item);
      return;
    }

    saveCart();
  };

  $scope.removeFromCart = function (item) {
    $scope.cart = $scope.cart.filter(function (cartItem) {
      return cartItem.slug !== item.slug;
    });
    saveCart();
  };

  $scope.clearCart = function () {
    $scope.cart = [];
    saveCart();
  };

  $scope.cartCount = function () {
    return $scope.cart.reduce(function (sum, item) {
      return sum + item.quantity;
    }, 0);
  };

  $scope.subtotal = function () {
    return roundCurrency(
      $scope.cart.reduce(function (sum, item) {
        return sum + item.price * item.quantity;
      }, 0)
    );
  };

  $scope.deliveryFee = function () {
    return $scope.subtotal() >= 799 || $scope.subtotal() === 0 ? 0 : 49;
  };

  $scope.tax = function () {
    return roundCurrency($scope.subtotal() * 0.05);
  };

  $scope.total = function () {
    return roundCurrency($scope.subtotal() + $scope.deliveryFee() + $scope.tax());
  };

  $scope.placeOrder = function () {
    if ($scope.cart.length === 0 || $scope.orderSubmitting) {
      return;
    }

    $scope.orderSubmitting = true;
    $scope.feedback = "";

    $http
      .post("/api/orders", {
        customer: $scope.checkout.customer,
        paymentMethod: $scope.checkout.paymentMethod,
        items: $scope.cart.map(function (item) {
          return {
            slug: item.slug,
            quantity: item.quantity
          };
        })
      }, {
        headers: userAuthHeaders()
      })
      .then(function (response) {
        $scope.latestOrder = response.data.order;
        $scope.apiMode = response.data.mode;
        $scope.orderLookup = response.data.order.orderNumber;
        $scope.lookupResult = response.data.order;
        $scope.clearCart();
        resetCheckout();

        $timeout(function () {
          $("#successModal").fadeIn(180);
        });
      })
      .catch(function (error) {
        showFeedback(error.data && error.data.message ? error.data.message : "Unable to place order. Please try again.");
      })
      .finally(function () {
        $scope.orderSubmitting = false;
      });
  };

  $scope.lookupOrder = function () {
    var orderNumber = ($scope.orderLookup || "").trim();

    if (!orderNumber) {
      $scope.lookupError = "Enter an order number first.";
      return;
    }

    $scope.lookupError = "";
    $scope.lookupResult = null;

    $http
      .get("/api/orders/" + encodeURIComponent(orderNumber))
      .then(function (response) {
        $scope.lookupResult = response.data.order;
        $scope.apiMode = response.data.mode;
      })
      .catch(function () {
        $scope.lookupError = "No order found with that number.";
      });
  };

  $scope.refreshAdmin = function () {
    loadAdminData();
  };

  $scope.adminLogin = function () {
    $scope.adminLoginError = "";

    $http
      .post("/api/admin/login", $scope.adminCredentials)
      .then(function (response) {
        $scope.adminToken = response.data.token;
        localStorage.setItem("freshHubAdminToken", response.data.token);
        window.location.href = "/admin";
      })
      .catch(function (error) {
        $scope.adminLoginError = error.data && error.data.message ? error.data.message : "Unable to login.";
      });
  };

  $scope.adminLogout = function () {
    localStorage.removeItem("freshHubAdminToken");
    $scope.adminToken = "";
    window.location.href = "/admin-login";
  };

  $scope.userLogin = function () {
    $scope.userLoginError = "";

    $http
      .post("/api/users/login", $scope.userLoginForm)
      .then(function (response) {
        saveUserSession(response.data.token, response.data.user);
        window.location.href = "/";
      })
      .catch(function (error) {
        $scope.userLoginError = error.data && error.data.message ? error.data.message : "Unable to login.";
      });
  };

  $scope.userSignup = function () {
    $scope.userSignupError = "";

    $http
      .post("/api/users/signup", $scope.userSignupForm)
      .then(function (response) {
        saveUserSession(response.data.token, response.data.user);
        window.location.href = "/";
      })
      .catch(function (error) {
        $scope.userSignupError = error.data && error.data.message ? error.data.message : "Unable to create account.";
      });
  };

  $scope.userLogout = function () {
    localStorage.removeItem("freshHubUserToken");
    localStorage.removeItem("freshHubUser");
    $scope.userToken = "";
    $scope.currentUser = null;
    window.location.href = "/";
  };

  $scope.updateOrderStatus = function (order) {
    if (!order || !order.orderNumber) {
      return;
    }

    order.updating = true;

    $http
      .patch("/api/orders/" + encodeURIComponent(order.orderNumber) + "/status", {
        status: order.status
      }, {
        headers: adminAuthHeaders()
      })
      .then(function (response) {
        angular.extend(order, response.data.order);
        $scope.apiMode = response.data.mode;

        if ($scope.lookupResult && $scope.lookupResult.orderNumber === order.orderNumber) {
          $scope.lookupResult = response.data.order;
        }

        loadAdminSummary();
      })
      .catch(function () {
        handleAdminError();
      })
      .finally(function () {
        order.updating = false;
      });
  };

  $scope.saveMenuItem = function () {
    if ($scope.menuSaving) {
      return;
    }

    $scope.menuSaving = true;
    $scope.feedback = "";

    var request = $scope.editingMenuSlug
      ? $http.put("/api/menu/" + encodeURIComponent($scope.editingMenuSlug), $scope.newMenuItem, {
          headers: adminAuthHeaders()
        })
      : $http.post("/api/menu", $scope.newMenuItem, {
        headers: adminAuthHeaders()
      });

    request
      .then(function (response) {
        $scope.newMenuItem = getEmptyMenuItem();
        $scope.editingMenuSlug = "";
        showFeedback(response.data.item.name + " saved.");
        loadAdminSummary();
        loadAdminMenu();
      })
      .catch(function (error) {
        if (error.status === 401) {
          handleAdminError();
          return;
        }

        showFeedback(error.data && error.data.message ? error.data.message : "Unable to add menu item.");
      })
      .finally(function () {
        $scope.menuSaving = false;
      });
  };

  $scope.editMenuItem = function (item) {
    $scope.editingMenuSlug = item.slug;
    $scope.newMenuItem = {
      name: item.name,
      category: item.category,
      description: item.description,
      price: item.price,
      image: item.image,
      rating: item.rating,
      prepTime: item.prepTime,
      spicyLevel: item.spicyLevel,
      tags: (item.tags || []).join(", "),
      isPopular: item.isPopular
    };
    showFeedback("Editing " + item.name + ".");
  };

  $scope.cancelMenuEdit = function () {
    $scope.editingMenuSlug = "";
    $scope.newMenuItem = getEmptyMenuItem();
    showFeedback("Menu form cleared.");
  };

  $scope.deleteMenuItem = function (item) {
    if (!window.confirm("Delete " + item.name + " from the menu?")) {
      return;
    }

    $http
      .delete("/api/menu/" + encodeURIComponent(item.slug), {
        headers: adminAuthHeaders()
      })
      .then(function () {
        showFeedback(item.name + " deleted.");
        loadAdminSummary();
        loadAdminMenu();
      })
      .catch(function (error) {
        if (error.status === 401) {
          handleAdminError();
          return;
        }

        showFeedback(error.data && error.data.message ? error.data.message : "Unable to delete menu item.");
      });
  };

  $scope.statusClass = function (status) {
    var classes = {
      "Kitchen received": "bg-amber-50 text-amber-700",
      Preparing: "bg-blue-50 text-blue-700",
      "Out for delivery": "bg-purple-50 text-purple-700",
      Delivered: "bg-emerald-50 text-emerald-700"
    };

    return classes[status] || "bg-slate-100 text-slate-700";
  };

  $scope.closeSuccessModal = function () {
    $("#successModal").fadeOut(150);
  };

  $scope.statusReached = function (status, order) {
    if (!order) {
      return false;
    }

    return $scope.statusSteps.indexOf(status) <= $scope.statusSteps.indexOf(order.status);
  };

  function loadMenu() {
    $scope.loadingMenu = true;

    $http
      .get("/api/menu", {
        params: {
          category: $scope.activeCategory,
          search: $scope.searchText
        }
      })
      .then(function (response) {
        $scope.menu = response.data.menu;
        $scope.apiMode = response.data.mode;

        var categoryNames = response.data.categories || [];
        var currentCategories = ["All"].concat(categoryNames);
        var allCategories = $scope.categories.concat(currentCategories).filter(function (value, index, array) {
          return value && array.indexOf(value) === index;
        });

        $scope.categories = allCategories;
      })
      .catch(function () {
        showFeedback("Unable to load menu items right now.");
      })
      .finally(function () {
        $scope.loadingMenu = false;
      });
  }

  function loadAdminData() {
    $scope.adminLoading = true;

    loadAdminSummary();
    loadAdminMenu();

    $http
      .get("/api/orders", {
        headers: adminAuthHeaders(),
        params: {
          limit: 12
        }
      })
      .then(function (response) {
        $scope.adminOrders = response.data.orders;
        $scope.apiMode = response.data.mode;
      })
      .catch(function (error) {
        if (error.status === 401) {
          handleAdminError();
          return;
        }

        showFeedback("Unable to load admin orders.");
      })
      .finally(function () {
        $scope.adminLoading = false;
      });
  }

  function loadAdminMenu() {
    $http
      .get("/api/menu")
      .then(function (response) {
        $scope.adminMenu = response.data.menu;
      })
      .catch(function () {
        showFeedback("Unable to load menu items.");
      });
  }

  function loadAdminSummary() {
    $http
      .get("/api/admin/summary", {
        headers: adminAuthHeaders()
      })
      .then(function (response) {
        $scope.adminSummary = response.data.summary;
        $scope.apiMode = response.data.mode;
      })
      .catch(function (error) {
        if (error.status === 401) {
          handleAdminError();
          return;
        }

        showFeedback("Unable to load admin summary.");
      });
  }

  function adminAuthHeaders() {
    return {
      Authorization: "Bearer " + $scope.adminToken
    };
  }

  function userAuthHeaders() {
    return $scope.userToken
      ? {
          Authorization: "Bearer " + $scope.userToken
        }
      : {};
  }

  function saveUserSession(token, user) {
    $scope.userToken = token;
    $scope.currentUser = user;
    localStorage.setItem("freshHubUserToken", token);
    localStorage.setItem("freshHubUser", JSON.stringify(user));
  }

  function loadUser() {
    try {
      return JSON.parse(localStorage.getItem("freshHubUser") || "null");
    } catch (error) {
      return null;
    }
  }

  function prefillCheckoutFromUser() {
    $scope.checkout.customer.name = $scope.currentUser.name || "";
    $scope.checkout.customer.email = $scope.currentUser.email || "";
    $scope.checkout.customer.phone = $scope.currentUser.phone || "";
    $scope.checkout.customer.address = $scope.currentUser.address || "";
  }

  function handleAdminError() {
    localStorage.removeItem("freshHubAdminToken");
    $scope.adminToken = "";
    window.location.href = "/admin-login";
  }

  function getEmptyMenuItem() {
    return {
      name: "",
      category: "",
      description: "",
      price: "",
      image: "",
      rating: 4.5,
      prepTime: "20 min",
      spicyLevel: "Mild",
      tags: "",
      isPopular: false
    };
  }

  function showFeedback(message) {
    $scope.feedback = message;
    $timeout.cancel($scope.feedbackTimer);
    $scope.feedbackTimer = $timeout(function () {
      $scope.feedback = "";
    }, 2600);
  }

  function resetCheckout() {
    $scope.checkout = {
      customer: {
        name: "",
        email: "",
        phone: "",
        address: "",
        notes: ""
      },
      paymentMethod: "Cash on Delivery"
    };
  }

  function loadCart() {
    try {
      return JSON.parse(localStorage.getItem("freshHubCart") || "[]");
    } catch (error) {
      return [];
    }
  }

  function saveCart() {
    localStorage.setItem("freshHubCart", JSON.stringify($scope.cart));
  }

  function roundCurrency(value) {
    return Math.round(value * 100) / 100;
  }
});

$(function () {
  $(window).on("scroll", function () {
    if ($(window).scrollTop() > 8) {
      $("#siteHeader").addClass("shadow-md");
    } else {
      $("#siteHeader").removeClass("shadow-md");
    }
  });

  $("#mobileMenuButton").on("click", function () {
    $("#mobileMenu").slideToggle(160);
  });

  $("body").on("click", "a[href^='#']", function (event) {
    var target = $($(this).attr("href"));

    if (target.length) {
      event.preventDefault();
      $("html, body").animate(
        {
          scrollTop: target.offset().top - 84
        },
        280
      );
      $("#mobileMenu").slideUp(140);
    }
  });

  $("body").on("click", ".modal-backdrop", function (event) {
    if ($(event.target).hasClass("modal-backdrop")) {
      $(event.target).fadeOut(150);
    }
  });
});
